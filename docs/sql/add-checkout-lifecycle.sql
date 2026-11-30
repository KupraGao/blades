-- Checkout, payment attempt, and stock reservation.
-- Manual execution in the Supabase SQL Editor.
-- Do NOT auto-run from the app. Do NOT run this on Production until the
-- operator explicitly approves that environment.
-- Existing orders, stock quantities, and notification history are not updated.
--
-- Run after:
--   docs/sql/add-order-notification-outbox.sql
--   docs/sql/add-checkout-contract-snapshot.sql
--   docs/sql/release-unsent-online-order.sql
--   docs/sql/add-bog-payment-lifecycle.sql
-- Re-running add-order-notification-outbox.sql after this file restores the
-- older notification function. Run this file again if that happens.
--
-- products.stock remains physical stock. reserved_quantity is the sum of
-- held reservations. sellable_stock is physical stock minus that sum.
-- held -> released only decreases reserved_quantity.
-- held -> consumed decreases reserved_quantity and physical stock once.
-- A new online order row is inserted only by apply_checkout_payment_receipt
-- after a matching completed receipt.

BEGIN;

DO $$
DECLARE
  stock_type text;
  violating bigint;
BEGIN
  IF to_regclass('public.products') IS NULL OR to_regclass('public.orders') IS NULL THEN
    RAISE EXCEPTION 'products and orders are required';
  END IF;

  SELECT data_type
  INTO stock_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'products'
    AND column_name = 'stock';

  IF stock_type NOT IN ('integer', 'numeric') THEN
    RAISE EXCEPTION 'products.stock must be integer or numeric';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'terms_version'
  ) OR to_regclass('public.terms_versions') IS NULL THEN
    RAISE EXCEPTION 'terms snapshot storage is required before checkout lifecycle';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'bog_create_order_attempted'
  ) THEN
    RAISE EXCEPTION 'orders.bog_create_order_attempted is required';
  END IF;

  IF to_regclass('public.payment_events') IS NULL THEN
    RAISE EXCEPTION 'public.payment_events is required';
  END IF;
END $$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS reserved_quantity integer NOT NULL DEFAULT 0;

DO $$
DECLARE
  stock_type text;
  violating bigint;
BEGIN
  SELECT count(*)
  INTO violating
  FROM public.products
  WHERE reserved_quantity < 0
     OR (stock IS NOT NULL AND stock < reserved_quantity);

  IF violating <> 0 THEN
    RAISE EXCEPTION 'products.stock does not cover reserved_quantity';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_reserved_quantity_nonnegative'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_reserved_quantity_nonnegative
      CHECK (reserved_quantity >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_stock_covers_reserved'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_stock_covers_reserved
      CHECK (stock IS NULL OR stock >= reserved_quantity);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'sellable_stock'
  ) THEN
    SELECT data_type
    INTO stock_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'stock';

    IF stock_type = 'integer' THEN
      ALTER TABLE public.products
        ADD COLUMN sellable_stock integer
        GENERATED ALWAYS AS (
          CASE
            WHEN stock IS NULL THEN NULL
            ELSE stock - reserved_quantity
          END
        ) STORED;
    ELSE
      ALTER TABLE public.products
        ADD COLUMN sellable_stock numeric
        GENERATED ALWAYS AS (
          CASE
            WHEN stock IS NULL THEN NULL
            ELSE stock - reserved_quantity
          END
        ) STORED;
    END IF;
  END IF;
END $$;

COMMENT ON COLUMN public.products.reserved_quantity IS
  'Units held by open checkout attempts. Not a second physical stock.';
COMMENT ON COLUMN public.products.sellable_stock IS
  'Physical stock minus held reservations. NULL when physical stock is NULL.';

CREATE TABLE IF NOT EXISTS public.checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL,
  user_id uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_email text NOT NULL,
  customer_address text NULL,
  customer_note text NULL,
  fulfillment_method text NOT NULL,
  payment_method text NOT NULL,
  terms_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkouts_idempotency_key_uidx UNIQUE (idempotency_key),
  CONSTRAINT checkouts_status_check CHECK (status IN ('open', 'completed')),
  CONSTRAINT checkouts_fulfillment_check CHECK (fulfillment_method IN ('delivery', 'pickup')),
  CONSTRAINT checkouts_payment_check CHECK (payment_method = 'online')
);

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_id uuid NOT NULL REFERENCES public.checkouts (id),
  status text NOT NULL,
  dispatch_state text NOT NULL DEFAULT 'unsent',
  bog_order_id text NULL,
  redirect_url text NULL,
  amount numeric NOT NULL,
  currency_code text NOT NULL DEFAULT 'GEL',
  request_fingerprint text NOT NULL,
  review_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT payment_attempts_status_check CHECK (
    status IN ('prepared', 'sending', 'awaiting', 'rejected', 'succeeded', 'needs_review')
  ),
  CONSTRAINT payment_attempts_dispatch_check CHECK (
    dispatch_state IN ('unsent', 'attempted', 'accepted')
  ),
  CONSTRAINT payment_attempts_currency_check CHECK (currency_code = 'GEL'),
  CONSTRAINT payment_attempts_amount_check CHECK (amount >= 0)
);

ALTER TABLE public.payment_attempts
  ADD COLUMN IF NOT EXISTS hold_expires_at timestamptz;

COMMENT ON COLUMN public.payment_attempts.hold_expires_at IS
  'Server clock deadline for prepared+unsent selection holds. Bank-attempted rows are not expired by this timer alone.';

CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_one_open_uidx
  ON public.payment_attempts (checkout_id)
  WHERE status IN ('prepared', 'sending', 'awaiting', 'needs_review');

CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_bog_order_id_uidx
  ON public.payment_attempts (bog_order_id)
  WHERE bog_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS payment_attempts_reconcile_idx
  ON public.payment_attempts (updated_at)
  WHERE status = 'awaiting' AND bog_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.checkout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_id uuid NOT NULL REFERENCES public.checkouts (id),
  payment_attempt_id uuid NOT NULL REFERENCES public.payment_attempts (id),
  product_id uuid NOT NULL REFERENCES public.products (id),
  quantity integer NOT NULL,
  unit_price numeric NOT NULL,
  title text NOT NULL,
  reservation_status text NOT NULL,
  CONSTRAINT checkout_items_quantity_check CHECK (quantity > 0),
  CONSTRAINT checkout_items_price_check CHECK (unit_price >= 0),
  CONSTRAINT checkout_items_status_check CHECK (
    reservation_status IN ('held', 'released', 'consumed')
  ),
  CONSTRAINT checkout_items_attempt_product_uidx UNIQUE (payment_attempt_id, product_id)
);

CREATE INDEX IF NOT EXISTS checkout_items_held_idx
  ON public.checkout_items (product_id)
  WHERE reservation_status = 'held';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS orders_checkout_id_uidx
  ON public.orders (checkout_id)
  WHERE checkout_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_checkout_id_fkey'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_checkout_id_fkey
      FOREIGN KEY (checkout_id) REFERENCES public.checkouts (id);
  END IF;
END $$;

ALTER TABLE public.payment_events
  ALTER COLUMN order_id DROP NOT NULL;

ALTER TABLE public.payment_events
  ADD COLUMN IF NOT EXISTS payment_attempt_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payment_events_payment_attempt_id_fkey'
      AND conrelid = 'public.payment_events'::regclass
  ) THEN
    ALTER TABLE public.payment_events
      ADD CONSTRAINT payment_events_payment_attempt_id_fkey
      FOREIGN KEY (payment_attempt_id) REFERENCES public.payment_attempts (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payment_events_has_subject'
      AND conrelid = 'public.payment_events'::regclass
  ) THEN
    ALTER TABLE public.payment_events
      ADD CONSTRAINT payment_events_has_subject
      CHECK (order_id IS NOT NULL OR payment_attempt_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS payment_events_attempt_idx
  ON public.payment_events (payment_attempt_id, created_at DESC);

ALTER TABLE public.checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.checkouts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.checkout_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.checkouts TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payment_attempts TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.checkout_items TO service_role;
-- completed receipts update payment_events.order_id after the paid order insert.
GRANT SELECT, INSERT, UPDATE ON TABLE public.payment_events TO service_role;
-- reserve/consume and paid-order creation run as service_role (SECURITY INVOKER).
GRANT SELECT, UPDATE ON TABLE public.products TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.orders TO service_role;
GRANT SELECT, INSERT ON TABLE public.order_items TO service_role;
GRANT SELECT ON TABLE public.terms_versions TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.order_notification_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.checkout_release_held(p_attempt_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_product_id uuid;
  v_held integer;
  v_updated integer;
BEGIN
  SELECT count(*)
  INTO v_held
  FROM public.checkout_items
  WHERE payment_attempt_id = p_attempt_id
    AND reservation_status = 'held';

  IF v_held = 0 THEN
    RETURN 0;
  END IF;

  FOR v_product_id IN
    SELECT product_id
    FROM public.checkout_items
    WHERE payment_attempt_id = p_attempt_id
      AND reservation_status = 'held'
    ORDER BY product_id
  LOOP
    PERFORM 1
    FROM public.products
    WHERE id = v_product_id
    FOR UPDATE;
  END LOOP;

  UPDATE public.products AS product
  SET reserved_quantity = product.reserved_quantity - item.quantity
  FROM public.checkout_items AS item
  WHERE item.payment_attempt_id = p_attempt_id
    AND item.reservation_status = 'held'
    AND product.id = item.product_id
    AND product.reserved_quantity >= item.quantity;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated <> v_held THEN
    RAISE EXCEPTION 'checkout:stock_update_failed' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.checkout_items
  SET reservation_status = 'released'
  WHERE payment_attempt_id = p_attempt_id
    AND reservation_status = 'held';

  RETURN v_held;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkout_consume_held(p_attempt_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_product_id uuid;
  v_held integer;
  v_updated integer;
BEGIN
  SELECT count(*)
  INTO v_held
  FROM public.checkout_items
  WHERE payment_attempt_id = p_attempt_id
    AND reservation_status = 'held';

  IF v_held = 0 THEN
    RAISE EXCEPTION 'checkout:stock_update_failed' USING ERRCODE = 'P0001';
  END IF;

  FOR v_product_id IN
    SELECT product_id
    FROM public.checkout_items
    WHERE payment_attempt_id = p_attempt_id
      AND reservation_status = 'held'
    ORDER BY product_id
  LOOP
    PERFORM 1
    FROM public.products
    WHERE id = v_product_id
    FOR UPDATE;
  END LOOP;

  UPDATE public.products AS product
  SET stock = product.stock - item.quantity,
      reserved_quantity = product.reserved_quantity - item.quantity
  FROM public.checkout_items AS item
  WHERE item.payment_attempt_id = p_attempt_id
    AND item.reservation_status = 'held'
    AND product.id = item.product_id
    AND product.stock IS NOT NULL
    AND product.stock >= item.quantity
    AND product.reserved_quantity >= item.quantity;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated <> v_held THEN
    RAISE EXCEPTION 'checkout:stock_update_failed' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.checkout_items
  SET reservation_status = 'consumed'
  WHERE payment_attempt_id = p_attempt_id
    AND reservation_status = 'held';

  RETURN v_held;
END;
$$;

REVOKE ALL ON FUNCTION public.checkout_release_held(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.checkout_consume_held(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_release_held(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.checkout_consume_held(uuid) TO service_role;

-- Lock-check prepared+unsent, release held rows, then mark rejected.
-- Returns released line count, or 0 when another txn already claimed/sent it.
CREATE OR REPLACE FUNCTION public.checkout_claim_and_release_prepared_unsent(
  p_attempt_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_dispatch text;
  v_released integer := 0;
  v_updated integer := 0;
BEGIN
  SELECT status, dispatch_state
  INTO v_status, v_dispatch
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF v_status IS DISTINCT FROM 'prepared'
     OR v_dispatch IS DISTINCT FROM 'unsent' THEN
    RETURN 0;
  END IF;

  v_released := public.checkout_release_held(p_attempt_id);

  UPDATE public.payment_attempts
  SET status = 'rejected',
      updated_at = clock_timestamp()
  WHERE id = p_attempt_id
    AND status = 'prepared'
    AND dispatch_state = 'unsent';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'checkout:release_status_conflict' USING ERRCODE = 'P0001';
  END IF;

  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION public.checkout_claim_and_release_prepared_unsent(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_claim_and_release_prepared_unsent(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.begin_online_checkout(
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_customer_address text,
  p_customer_note text,
  p_fulfillment_method text,
  p_payment_method text,
  p_user_id uuid,
  p_items jsonb,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_customer_name text;
  v_customer_phone text;
  v_customer_email text;
  v_customer_address text;
  v_customer_note text;
  v_terms_version text;
  v_confirmed_total numeric;
  v_confirmed_prices jsonb := '{}'::jsonb;
  item jsonb;
  product_id uuid;
  raw_quantity numeric;
  line_quantity integer;
  combined_quantity bigint;
  quantities jsonb := '{}'::jsonb;
  product_ids uuid[] := ARRAY[]::uuid[];
  ids uuid[] := ARRAY[]::uuid[];
  titles text[] := ARRAY[]::text[];
  unit_prices numeric[] := ARRAY[]::numeric[];
  line_quantities integer[] := ARRAY[]::integer[];
  locked_product record;
  locked_count integer := 0;
  expected_count integer;
  unit_price numeric;
  line_title text;
  subtotal numeric := 0;
  v_fingerprint text;
  v_checkout public.checkouts%ROWTYPE;
  v_attempt public.payment_attempts%ROWTYPE;
  v_open_attempt_id uuid := NULL;
  v_has_checkout boolean := false;
  v_order_id uuid;
  v_legacy_id uuid;
  v_available integer;
  v_own integer;
  v_lines jsonb;
BEGIN
  IF p_idempotency_key IS NULL
     OR p_idempotency_key::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'checkout:invalid_idempotency_key' USING ERRCODE = 'P0001';
  END IF;

  IF p_payment_method IS DISTINCT FROM 'online' THEN
    RAISE EXCEPTION 'checkout:invalid_payment' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'checkout:invalid_fulfillment' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('public.begin_online_checkout'),
    hashtext(p_idempotency_key::text)
  );

  IF to_regprocedure('public.release_expired_checkout_holds()') IS NOT NULL THEN
    PERFORM public.release_expired_checkout_holds();
  END IF;

  SELECT id
  INTO v_legacy_id
  FROM public.orders
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'result', 'legacy_order',
      'order_id', v_legacy_id
    );
  END IF;

  v_customer_name := btrim(COALESCE(p_customer_name, ''));
  IF char_length(v_customer_name) < 2 THEN
    RAISE EXCEPTION 'checkout:invalid_customer_name_min' USING ERRCODE = 'P0001';
  END IF;

  v_customer_phone := btrim(COALESCE(p_customer_phone, ''));
  IF char_length(v_customer_phone) < 9 THEN
    RAISE EXCEPTION 'checkout:invalid_phone' USING ERRCODE = 'P0001';
  END IF;

  v_customer_email := NULLIF(btrim(COALESCE(p_customer_email, '')), '');
  IF v_customer_email IS NULL THEN
    RAISE EXCEPTION 'checkout:email_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'checkout:invalid_email' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method = 'pickup' THEN
    v_customer_address := NULL;
  ELSE
    v_customer_address := btrim(COALESCE(p_customer_address, ''));
    IF char_length(v_customer_address) < 5 THEN
      RAISE EXCEPTION 'checkout:invalid_address_min' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_customer_note := NULLIF(btrim(COALESCE(p_customer_note, '')), '');

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'checkout:empty_cart' USING ERRCODE = 'P0001';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      product_id := btrim(item ->> 'product_id')::uuid;
      raw_quantity := (item ->> 'quantity')::numeric;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'checkout:invalid_product_id' USING ERRCODE = 'P0001';
    END;

    IF raw_quantity IS NULL
       OR raw_quantity <> trunc(raw_quantity)
       OR raw_quantity <= 0
       OR raw_quantity > 2147483647 THEN
      RAISE EXCEPTION 'checkout:invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    line_quantity := raw_quantity::integer;
    combined_quantity := COALESCE((quantities ->> product_id::text)::bigint, 0) + line_quantity;
    IF combined_quantity > 2147483647 THEN
      RAISE EXCEPTION 'checkout:invalid_quantity' USING ERRCODE = 'P0001';
    END IF;
    quantities := quantities || jsonb_build_object(product_id::text, combined_quantity);
  END LOOP;

  SELECT COALESCE(array_agg(key::uuid ORDER BY key::uuid), ARRAY[]::uuid[])
  INTO product_ids
  FROM jsonb_each(quantities);

  expected_count := COALESCE(array_length(product_ids, 1), 0);

  SELECT *
  INTO v_checkout
  FROM public.checkouts
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND AND v_checkout.user_id IS NOT NULL
     AND v_checkout.user_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'checkout:forbidden' USING ERRCODE = 'P0001';
  END IF;

  IF FOUND AND v_checkout.status = 'completed' THEN
    SELECT id
    INTO v_order_id
    FROM public.orders
    WHERE checkout_id = v_checkout.id;

    RETURN jsonb_build_object(
      'result', 'already_paid',
      'checkout_id', v_checkout.id,
      'order_id', v_order_id
    );
  END IF;

  IF FOUND THEN
    v_has_checkout := true;
    SELECT *
    INTO v_attempt
    FROM public.payment_attempts
    WHERE checkout_id = v_checkout.id
      AND status IN ('prepared', 'sending', 'awaiting', 'needs_review')
    FOR UPDATE;

    IF FOUND AND v_attempt.status = 'prepared' AND v_attempt.dispatch_state = 'unsent' THEN
      IF v_attempt.hold_expires_at IS NOT NULL
         AND v_attempt.hold_expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'checkout:hold_expired' USING ERRCODE = 'P0001';
      END IF;
      v_open_attempt_id := v_attempt.id;
    ELSIF FOUND THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'product_id', held_item.product_id,
        'quantity', held_item.quantity
      ) ORDER BY held_item.product_id), '[]'::jsonb)
      INTO v_lines
      FROM public.checkout_items AS held_item
      WHERE held_item.payment_attempt_id = v_attempt.id;

      RETURN jsonb_build_object(
        'result', CASE
          WHEN v_attempt.status = 'needs_review' THEN 'needs_review'
          WHEN NULLIF(btrim(COALESCE(v_attempt.redirect_url, '')), '') IS NOT NULL THEN 'redirect_ready'
          ELSE 'awaiting'
        END,
        'checkout_id', v_checkout.id,
        'attempt_id', v_attempt.id,
        'redirect_url', v_attempt.redirect_url,
        'lines', v_lines
      );
    END IF;
  END IF;

  FOR locked_product IN
    SELECT p.id, btrim(p.title) AS title, p.price, p.sale_price, p.stock, p.reserved_quantity
    FROM public.products p
    WHERE p.id = ANY (product_ids)
    ORDER BY p.id
    FOR UPDATE OF p
  LOOP
    line_quantity := (quantities ->> locked_product.id::text)::integer;
    line_title := COALESCE(locked_product.title, '');
    v_own := 0;

    IF v_open_attempt_id IS NOT NULL THEN
      SELECT COALESCE(held_item.quantity, 0)
      INTO v_own
      FROM public.checkout_items AS held_item
      WHERE held_item.payment_attempt_id = v_open_attempt_id
        AND held_item.product_id = locked_product.id
        AND held_item.reservation_status = 'held';
    END IF;

    IF locked_product.stock IS NULL OR line_title = '' THEN
      RAISE EXCEPTION '%', format('checkout:null_stock|%s', line_title) USING ERRCODE = 'P0001';
    END IF;

    IF locked_product.price IS NULL OR locked_product.price < 0 THEN
      RAISE EXCEPTION '%', format('checkout:invalid_price|%s', line_title) USING ERRCODE = 'P0001';
    END IF;

    v_available := locked_product.stock - locked_product.reserved_quantity + COALESCE(v_own, 0);
    IF v_available < line_quantity THEN
      RAISE EXCEPTION '%', format('checkout:insufficient_stock|%s', line_title) USING ERRCODE = 'P0001';
    END IF;

    unit_price := CASE
      WHEN locked_product.sale_price IS NOT NULL
       AND locked_product.sale_price > 0
       AND locked_product.sale_price < locked_product.price
      THEN locked_product.sale_price
      ELSE locked_product.price
    END;

    locked_count := locked_count + 1;
    ids := array_append(ids, locked_product.id);
    titles := array_append(titles, line_title);
    unit_prices := array_append(unit_prices, unit_price);
    line_quantities := array_append(line_quantities, line_quantity);
    subtotal := subtotal + (unit_price * line_quantity);
  END LOOP;

  IF locked_count <> expected_count OR locked_count = 0 THEN
    RAISE EXCEPTION 'checkout:products_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method = 'delivery' AND subtotal < 150 THEN
    RAISE EXCEPTION 'checkout:delivery_minimum' USING ERRCODE = 'P0001';
  END IF;

  v_confirmed_total := NULL;
  v_terms_version := NULL;
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      unit_price := (item ->> 'confirmed_unit_price')::numeric;
      line_title := NULL;
      IF v_confirmed_total IS NULL THEN
        v_confirmed_total := (item ->> 'confirmed_order_total')::numeric;
      ELSIF v_confirmed_total IS DISTINCT FROM (item ->> 'confirmed_order_total')::numeric THEN
        RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
      END IF;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'checkout:price_not_confirmed' USING ERRCODE = 'P0001';
    END;

    IF unit_price IS NULL OR v_confirmed_total IS NULL THEN
      RAISE EXCEPTION 'checkout:price_not_confirmed' USING ERRCODE = 'P0001';
    END IF;

    product_id := btrim(item ->> 'product_id')::uuid;
    IF v_confirmed_prices ? product_id::text
       AND (v_confirmed_prices ->> product_id::text)::numeric IS DISTINCT FROM unit_price THEN
      RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
    END IF;
    v_confirmed_prices := v_confirmed_prices || jsonb_build_object(product_id::text, unit_price);

    IF v_terms_version IS NULL THEN
      v_terms_version := NULLIF(btrim(COALESCE(item ->> 'terms_version', '')), '');
    ELSIF v_terms_version IS DISTINCT FROM NULLIF(btrim(COALESCE(item ->> 'terms_version', '')), '') THEN
      RAISE EXCEPTION 'checkout:terms_version_invalid' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF v_confirmed_total IS DISTINCT FROM subtotal THEN
    RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
  END IF;

  FOR locked_count IN 1..expected_count LOOP
    IF (v_confirmed_prices ->> ids[locked_count]::text)::numeric IS DISTINCT FROM unit_prices[locked_count] THEN
      RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF v_terms_version IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.terms_versions WHERE version = v_terms_version
  ) THEN
    RAISE EXCEPTION 'checkout:terms_version_invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', ids[ordinality],
    'quantity', line_quantities[ordinality],
    'unit_price', unit_prices[ordinality]
  ) ORDER BY ids[ordinality]), '[]'::jsonb)
  INTO v_lines
  FROM unnest(ids) WITH ORDINALITY AS listed(id, ordinality);

  v_fingerprint := jsonb_build_object(
    'v', 1,
    'customer_name', v_customer_name,
    'customer_phone', v_customer_phone,
    'customer_email', v_customer_email,
    'customer_address', v_customer_address,
    'customer_note', v_customer_note,
    'fulfillment_method', p_fulfillment_method,
    'terms_version', v_terms_version,
    'items', v_lines
  )::text;

  -- Reuse an open selection hold when line items match. Customer/fingerprint
  -- updates must not release the 5-minute reserve or mint a second hold.
  IF v_open_attempt_id IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'product_id', held_item.product_id,
      'quantity', held_item.quantity
    ) ORDER BY held_item.product_id), '[]'::jsonb)
    INTO v_lines
    FROM public.checkout_items AS held_item
    WHERE held_item.payment_attempt_id = v_open_attempt_id
      AND held_item.reservation_status = 'held';

    IF v_lines = (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'product_id', ids[ordinality],
        'quantity', line_quantities[ordinality]
      ) ORDER BY ids[ordinality]), '[]'::jsonb)
      FROM unnest(ids) WITH ORDINALITY AS listed(id, ordinality)
    ) THEN
      UPDATE public.checkouts
      SET customer_name = v_customer_name,
          customer_phone = v_customer_phone,
          customer_email = v_customer_email,
          customer_address = v_customer_address,
          customer_note = v_customer_note,
          fulfillment_method = p_fulfillment_method,
          terms_version = v_terms_version,
          terms_accepted_at = clock_timestamp(),
          updated_at = clock_timestamp()
      WHERE id = v_checkout.id;

      UPDATE public.payment_attempts
      SET amount = subtotal,
          request_fingerprint = v_fingerprint,
          updated_at = clock_timestamp()
      WHERE id = v_open_attempt_id
        AND status = 'prepared'
        AND dispatch_state = 'unsent';

      RETURN jsonb_build_object(
        'result', 'attempt_ready',
        'checkout_id', v_checkout.id,
        'attempt_id', v_open_attempt_id,
        'expires_at', v_attempt.hold_expires_at,
        'lines', v_lines
      );
    END IF;

    -- Status must be claimed for release before held rows are freed.
    -- A parallel claim/send that already left prepared+unsent must win.
    IF public.checkout_claim_and_release_prepared_unsent(v_open_attempt_id) = 0 THEN
      SELECT *
      INTO v_attempt
      FROM public.payment_attempts
      WHERE id = v_open_attempt_id
      FOR UPDATE;

      IF FOUND AND v_attempt.status IS DISTINCT FROM 'rejected' THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'product_id', held_item.product_id,
          'quantity', held_item.quantity
        ) ORDER BY held_item.product_id), '[]'::jsonb)
        INTO v_lines
        FROM public.checkout_items AS held_item
        WHERE held_item.payment_attempt_id = v_attempt.id;

        RETURN jsonb_build_object(
          'result', CASE
            WHEN v_attempt.status = 'needs_review' THEN 'needs_review'
            WHEN NULLIF(btrim(COALESCE(v_attempt.redirect_url, '')), '') IS NOT NULL
              THEN 'redirect_ready'
            ELSE 'awaiting'
          END,
          'checkout_id', v_checkout.id,
          'attempt_id', v_attempt.id,
          'redirect_url', v_attempt.redirect_url,
          'lines', v_lines
        );
      END IF;
    END IF;
    v_open_attempt_id := NULL;
  END IF;

  IF NOT v_has_checkout THEN
    INSERT INTO public.checkouts (
      idempotency_key,
      user_id,
      customer_name,
      customer_phone,
      customer_email,
      customer_address,
      customer_note,
      fulfillment_method,
      payment_method,
      terms_version,
      terms_accepted_at
    )
    VALUES (
      p_idempotency_key,
      p_user_id,
      v_customer_name,
      v_customer_phone,
      v_customer_email,
      v_customer_address,
      v_customer_note,
      p_fulfillment_method,
      'online',
      v_terms_version,
      clock_timestamp()
    )
    RETURNING * INTO v_checkout;
  ELSE
    UPDATE public.checkouts
    SET customer_name = v_customer_name,
        customer_phone = v_customer_phone,
        customer_email = v_customer_email,
        customer_address = v_customer_address,
        customer_note = v_customer_note,
        fulfillment_method = p_fulfillment_method,
        terms_version = v_terms_version,
        terms_accepted_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = v_checkout.id
    RETURNING * INTO v_checkout;
  END IF;

  INSERT INTO public.payment_attempts (
    checkout_id,
    status,
    dispatch_state,
    amount,
    currency_code,
    request_fingerprint,
    hold_expires_at
  )
  VALUES (
    v_checkout.id,
    'prepared',
    'unsent',
    subtotal,
    'GEL',
    v_fingerprint,
    clock_timestamp() + interval '5 minutes'
  )
  RETURNING * INTO v_attempt;

  INSERT INTO public.checkout_items (
    checkout_id,
    payment_attempt_id,
    product_id,
    quantity,
    unit_price,
    title,
    reservation_status
  )
  SELECT
    v_checkout.id,
    v_attempt.id,
    snapshot.product_id,
    snapshot.quantity,
    snapshot.unit_price,
    snapshot.title,
    'held'
  FROM unnest(ids, titles, unit_prices, line_quantities)
    AS snapshot(product_id, title, unit_price, quantity);

  UPDATE public.products AS product
  SET reserved_quantity = product.reserved_quantity + requested.quantity
  FROM unnest(ids, line_quantities) AS requested(product_id, quantity)
  WHERE product.id = requested.product_id
    AND product.stock IS NOT NULL
    AND product.stock - product.reserved_quantity >= requested.quantity;

  GET DIAGNOSTICS locked_count = ROW_COUNT;

  IF locked_count <> expected_count THEN
    RAISE EXCEPTION 'checkout:stock_update_failed' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', held_item.product_id,
    'quantity', held_item.quantity
  ) ORDER BY held_item.product_id), '[]'::jsonb)
  INTO v_lines
  FROM public.checkout_items AS held_item
  WHERE held_item.payment_attempt_id = v_attempt.id;

  RETURN jsonb_build_object(
    'result', 'attempt_ready',
    'checkout_id', v_checkout.id,
    'attempt_id', v_attempt.id,
    'expires_at', v_attempt.hold_expires_at,
    'lines', v_lines
  );
END;
$$;

REVOKE ALL ON FUNCTION public.begin_online_checkout(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_online_checkout(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_payment_attempt_send(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt public.payment_attempts%ROWTYPE;
BEGIN
  IF to_regprocedure('public.release_expired_checkout_holds()') IS NOT NULL THEN
    PERFORM public.release_expired_checkout_holds();
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment:order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.status = 'prepared'
     AND v_attempt.dispatch_state = 'unsent'
     AND v_attempt.hold_expires_at IS NOT NULL
     AND v_attempt.hold_expires_at <= clock_timestamp() THEN
    PERFORM public.checkout_claim_and_release_prepared_unsent(v_attempt.id);
    RAISE EXCEPTION 'checkout:hold_expired' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.status = 'prepared' AND v_attempt.dispatch_state = 'unsent' THEN
    UPDATE public.payment_attempts
    SET status = 'sending',
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id
      AND status = 'prepared'
      AND dispatch_state = 'unsent';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'payment:attach_conflict' USING ERRCODE = 'P0001';
    END IF;

    RETURN jsonb_build_object('result', 'claimed', 'attempt_id', v_attempt.id);
  END IF;

  RETURN jsonb_build_object(
    'result', CASE
      WHEN v_attempt.status = 'succeeded' THEN 'succeeded'
      WHEN v_attempt.status = 'rejected' THEN 'rejected'
      WHEN v_attempt.status = 'needs_review' THEN 'needs_review'
      WHEN NULLIF(btrim(COALESCE(v_attempt.redirect_url, '')), '') IS NOT NULL THEN 'redirect_ready'
      ELSE 'busy'
    END,
    'attempt_id', v_attempt.id,
    'redirect_url', v_attempt.redirect_url
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_payment_attempt_send(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_payment_attempt_send(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.record_payment_attempt_result(
  p_attempt_id uuid,
  p_outcome text,
  p_bog_order_id text DEFAULT NULL,
  p_redirect_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt public.payment_attempts%ROWTYPE;
  v_bog_order_id text;
  v_redirect_url text;
  v_released_id uuid;
BEGIN
  IF p_outcome NOT IN ('unsent', 'uncertain', 'accepted') THEN
    RAISE EXCEPTION 'payment:invalid_receipt' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment:order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.status = 'succeeded' OR v_attempt.dispatch_state = 'accepted' THEN
    RETURN jsonb_build_object(
      'result', 'accepted',
      'attempt_id', v_attempt.id,
      'redirect_url', v_attempt.redirect_url
    );
  END IF;

  IF v_attempt.status = 'rejected' THEN
    RETURN jsonb_build_object('result', 'released', 'attempt_id', v_attempt.id);
  END IF;

  IF p_outcome = 'unsent' THEN
    -- Confirmed pre-dispatch failure only. After possible HTTP send, callers
    -- must record uncertain — never unsent — so bank-in-flight holds stay.
    IF v_attempt.dispatch_state IS DISTINCT FROM 'unsent' THEN
      UPDATE public.payment_attempts
      SET status = 'awaiting',
          updated_at = clock_timestamp()
      WHERE id = v_attempt.id
        AND status IN ('prepared', 'sending', 'awaiting');
      RETURN jsonb_build_object('result', 'awaiting', 'attempt_id', v_attempt.id);
    END IF;

    UPDATE public.payment_attempts
    SET status = 'rejected',
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id
      AND dispatch_state = 'unsent'
      AND status IN ('prepared', 'sending')
    RETURNING id INTO v_released_id;

    IF v_released_id IS NULL THEN
      RETURN jsonb_build_object('result', 'awaiting', 'attempt_id', p_attempt_id);
    END IF;

    PERFORM public.checkout_release_held(p_attempt_id);
    RETURN jsonb_build_object('result', 'released', 'attempt_id', p_attempt_id);
  END IF;

  IF p_outcome = 'uncertain' THEN
    -- Confirmed bank redirect (accepted + bog_order_id) stays held for Payment
    -- Details / callback. Uncertain Create Order without a bank order id must
    -- not block sellable stock for 24h or indefinitely; keep the attempt for
    -- finance review. Late completed → quarantine_late_completed.
    IF v_attempt.bog_order_id IS NOT NULL
       OR v_attempt.dispatch_state = 'accepted' THEN
      UPDATE public.payment_attempts
      SET status = 'awaiting',
          updated_at = clock_timestamp()
      WHERE id = v_attempt.id
        AND status IN ('prepared', 'sending', 'awaiting', 'needs_review');
      RETURN jsonb_build_object('result', 'awaiting', 'attempt_id', v_attempt.id);
    END IF;

    UPDATE public.payment_attempts
    SET status = 'rejected',
        dispatch_state = CASE
          WHEN dispatch_state = 'unsent' THEN 'attempted'
          ELSE dispatch_state
        END,
        review_required = true,
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id
      AND status IN ('prepared', 'sending', 'awaiting', 'needs_review')
    RETURNING id INTO v_released_id;

    IF v_released_id IS NULL THEN
      RETURN jsonb_build_object('result', 'released', 'attempt_id', p_attempt_id);
    END IF;

    PERFORM public.checkout_release_held(p_attempt_id);

    INSERT INTO public.payment_attempt_actions (
      payment_attempt_id,
      action,
      actor_label,
      reason,
      evidence
    )
    VALUES (
      p_attempt_id,
      'review_escalated',
      'system',
      'uncertain_create_order',
      'reservation_released'
    )
    ON CONFLICT (payment_attempt_id) WHERE action = 'review_escalated' DO NOTHING;

    RETURN jsonb_build_object(
      'result', 'released',
      'attempt_id', p_attempt_id,
      'review_required', true
    );
  END IF;

  v_bog_order_id := btrim(COALESCE(p_bog_order_id, ''));
  v_redirect_url := btrim(COALESCE(p_redirect_url, ''));
  IF v_bog_order_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$' OR v_redirect_url = '' THEN
    RAISE EXCEPTION 'payment:invalid_provider_order_id' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.bog_order_id IS NOT NULL
     AND v_attempt.bog_order_id IS DISTINCT FROM v_bog_order_id THEN
    UPDATE public.payment_attempts
    SET status = 'needs_review',
        review_required = true,
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id;
    RETURN jsonb_build_object('result', 'needs_review', 'attempt_id', v_attempt.id);
  END IF;

  UPDATE public.payment_attempts
  SET status = 'awaiting',
      dispatch_state = 'accepted',
      bog_order_id = v_bog_order_id,
      redirect_url = v_redirect_url,
      updated_at = clock_timestamp()
  WHERE id = v_attempt.id
    AND status IN ('prepared', 'sending', 'awaiting');

  RETURN jsonb_build_object(
    'result', 'accepted',
    'attempt_id', v_attempt.id,
    'redirect_url', v_redirect_url
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_payment_attempt_result(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_attempt_result(uuid, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_checkout_payment_receipt(
  p_provider_order_id text,
  p_external_order_id text,
  p_receipt_status text,
  p_request_amount text,
  p_transfer_amount text,
  p_refund_amount text,
  p_currency_code text,
  p_reject_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_provider_order_id text;
  v_external_order_id text;
  v_receipt_status text;
  v_request_amount text;
  v_transfer_amount text;
  v_refund_amount text;
  v_currency_code text;
  v_attempt public.payment_attempts%ROWTYPE;
  v_checkout public.checkouts%ROWTYPE;
  v_order_id uuid;
  v_disposition text;
  v_event_id uuid;
  v_amount_ok boolean;
BEGIN
  v_provider_order_id := btrim(COALESCE(p_provider_order_id, ''));
  v_external_order_id := btrim(COALESCE(p_external_order_id, ''));
  v_receipt_status := btrim(COALESCE(p_receipt_status, ''));
  v_request_amount := btrim(COALESCE(p_request_amount, ''));
  v_transfer_amount := btrim(COALESCE(p_transfer_amount, ''));
  v_refund_amount := btrim(COALESCE(p_refund_amount, ''));
  v_currency_code := btrim(COALESCE(p_currency_code, ''));

  IF v_provider_order_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'
     OR v_external_order_id = ''
     OR v_receipt_status = ''
     OR v_request_amount !~ '^(?:0|[1-9]\d*)(?:\.\d+)?$'
     OR v_transfer_amount !~ '^(?:0|[1-9]\d*)(?:\.\d+)?$'
     OR v_refund_amount !~ '^(?:0|[1-9]\d*)(?:\.\d+)?$'
     OR v_currency_code !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'payment:invalid_receipt' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id::text = lower(v_external_order_id)
     OR bog_order_id = v_provider_order_id
  ORDER BY CASE WHEN id::text = lower(v_external_order_id) THEN 0 ELSE 1 END
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_checkout_attempt');
  END IF;

  SELECT *
  INTO v_checkout
  FROM public.checkouts
  WHERE id = v_attempt.checkout_id
  FOR UPDATE;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id = v_attempt.id
  FOR UPDATE;

  SELECT id
  INTO v_order_id
  FROM public.orders
  WHERE checkout_id = v_checkout.id;

  v_amount_ok := v_currency_code = 'GEL'
    AND v_request_amount::numeric = v_attempt.amount
    AND (
      v_receipt_status <> 'completed'
      OR v_transfer_amount::numeric = v_request_amount::numeric
    );

  IF lower(v_external_order_id) IS DISTINCT FROM lower(v_attempt.id::text) THEN
    v_disposition := 'identity_mismatch';
  ELSIF v_attempt.bog_order_id IS NOT NULL
        AND v_attempt.bog_order_id IS DISTINCT FROM v_provider_order_id THEN
    v_disposition := 'provider_order_mismatch';
  ELSIF v_receipt_status = 'completed' AND v_currency_code IS DISTINCT FROM 'GEL' THEN
    v_disposition := 'currency_mismatch';
  ELSIF v_receipt_status = 'completed' AND NOT v_amount_ok THEN
    v_disposition := 'amount_mismatch';
  ELSIF v_receipt_status = 'completed' AND v_attempt.status = 'succeeded' THEN
    v_disposition := 'already_paid';
  ELSIF v_receipt_status = 'completed' AND v_attempt.status = 'rejected' THEN
    v_disposition := 'quarantine_late_completed';
  ELSIF v_receipt_status = 'completed' AND v_order_id IS NOT NULL THEN
    v_disposition := 'contradictory_state';
  ELSIF v_receipt_status = 'completed'
        AND v_attempt.status IN ('prepared', 'sending', 'awaiting', 'needs_review') THEN
    -- Inventory already released (uncertain / escalate) must not call consume.
    IF NOT EXISTS (
      SELECT 1
      FROM public.checkout_items
      WHERE payment_attempt_id = v_attempt.id
        AND reservation_status = 'held'
    ) THEN
      v_disposition := 'quarantine_late_completed';
    ELSE
      v_disposition := 'applied_paid';
    END IF;
  ELSIF v_receipt_status = 'rejected' AND v_attempt.status = 'succeeded' THEN
    v_disposition := 'contradictory_state';
  ELSIF v_receipt_status = 'rejected' AND v_amount_ok THEN
    v_disposition := 'provider_rejected';
  ELSIF v_receipt_status = 'rejected' THEN
    v_disposition := 'contradictory_state';
  ELSIF v_receipt_status IN ('refund_requested', 'refunded', 'refunded_partially') THEN
    v_disposition := 'observed_refund';
  ELSIF v_receipt_status IN (
    'created', 'processing', 'auth_requested', 'blocked', 'partial_completed'
  ) THEN
    v_disposition := 'observed';
  ELSE
    v_disposition := 'unknown_status';
  END IF;

  IF v_attempt.bog_order_id IS NULL
     AND lower(v_external_order_id) = lower(v_attempt.id::text)
     AND v_disposition NOT IN ('identity_mismatch', 'provider_order_mismatch') THEN
    UPDATE public.payment_attempts
    SET bog_order_id = v_provider_order_id,
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id
      AND bog_order_id IS NULL;
  END IF;

  INSERT INTO public.payment_events (
    order_id,
    payment_attempt_id,
    provider,
    provider_order_id,
    external_order_id,
    receipt_status,
    request_amount,
    transfer_amount,
    refund_amount,
    currency_code,
    reject_reason,
    disposition
  )
  VALUES (
    v_order_id,
    v_attempt.id,
    'bog',
    v_provider_order_id,
    v_external_order_id,
    v_receipt_status,
    v_request_amount,
    v_transfer_amount,
    v_refund_amount,
    v_currency_code,
    NULLIF(btrim(COALESCE(p_reject_reason, '')), ''),
    v_disposition
  )
  ON CONFLICT ON CONSTRAINT payment_events_receipt_uidx DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object(
      'result', 'already_recorded',
      'order_id', COALESCE(v_order_id, v_attempt.id),
      'external_order_id', v_attempt.id,
      'payment_status', CASE WHEN v_order_id IS NULL THEN NULL ELSE 'paid' END
    );
  END IF;

  IF v_disposition = 'applied_paid' THEN
    PERFORM public.checkout_consume_held(v_attempt.id);

    INSERT INTO public.orders (
      customer_name,
      customer_phone,
      customer_email,
      customer_address,
      customer_note,
      fulfillment_method,
      payment_method,
      payment_status,
      payment_provider,
      payment_provider_order_id,
      paid_at,
      total_price,
      status,
      user_id,
      idempotency_key,
      idempotency_fingerprint,
      terms_version,
      terms_accepted_at,
      currency,
      delivery_fee,
      checkout_id,
      bog_create_order_attempted
    )
    VALUES (
      v_checkout.customer_name,
      v_checkout.customer_phone,
      v_checkout.customer_email,
      v_checkout.customer_address,
      v_checkout.customer_note,
      v_checkout.fulfillment_method,
      'online',
      'paid',
      'bog',
      v_provider_order_id,
      clock_timestamp(),
      v_attempt.amount,
      'pending',
      v_checkout.user_id,
      v_checkout.idempotency_key,
      v_attempt.request_fingerprint,
      v_checkout.terms_version,
      v_checkout.terms_accepted_at,
      'GEL',
      0,
      v_checkout.id,
      true
    )
    RETURNING id INTO v_order_id;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_title,
      product_price,
      quantity
    )
    SELECT
      v_order_id,
      product_id,
      title,
      unit_price,
      quantity
    FROM public.checkout_items
    WHERE payment_attempt_id = v_attempt.id
      AND reservation_status = 'consumed';

    UPDATE public.payment_attempts
    SET status = 'succeeded',
        dispatch_state = 'accepted',
        bog_order_id = COALESCE(bog_order_id, v_provider_order_id),
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id;

    UPDATE public.checkouts
    SET status = 'completed',
        updated_at = clock_timestamp()
    WHERE id = v_checkout.id;

    UPDATE public.payment_events
    SET order_id = v_order_id
    WHERE id = v_event_id;

    IF to_regclass('public.order_notification_outbox') IS NOT NULL THEN
      INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
      VALUES
        (v_order_id, 'order_received', 'email'),
        (v_order_id, 'payment_confirmed', 'email'),
        (v_order_id, 'admin_paid_order_notification', 'email')
      ON CONFLICT (order_id, event_type, channel) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
      'result', 'applied_paid',
      'order_id', v_order_id,
      'external_order_id', v_attempt.id,
      'payment_status', 'paid',
      'event_id', v_event_id
    );
  END IF;

  IF v_disposition = 'provider_rejected' THEN
    PERFORM public.checkout_release_held(v_attempt.id);
    UPDATE public.payment_attempts
    SET status = 'rejected',
        bog_order_id = COALESCE(bog_order_id, v_provider_order_id),
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id
      AND status IN ('prepared', 'sending', 'awaiting', 'needs_review');
  ELSIF v_disposition IN (
    'identity_mismatch',
    'provider_order_mismatch',
    'currency_mismatch',
    'amount_mismatch',
    'contradictory_state'
  ) THEN
    UPDATE public.payment_attempts
    SET status = CASE
          WHEN status IN ('rejected', 'succeeded') THEN status
          ELSE 'needs_review'
        END,
        review_required = true,
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id;
  ELSIF v_disposition = 'quarantine_late_completed' THEN
    UPDATE public.payment_attempts
    SET review_required = true,
        updated_at = clock_timestamp()
    WHERE id = v_attempt.id;

    INSERT INTO public.payment_attempt_actions (
      payment_attempt_id,
      action,
      actor_label,
      reason,
      evidence
    )
    VALUES (
      v_attempt.id,
      'late_payment_recorded',
      'system',
      'completed_after_release',
      'provider_order_id:' || v_provider_order_id
    );
  END IF;

  RETURN jsonb_build_object(
    'result', v_disposition,
    'order_id', COALESCE(v_order_id, v_attempt.id),
    'external_order_id', v_attempt.id,
    'payment_status', CASE WHEN v_attempt.status = 'succeeded' THEN 'paid' ELSE NULL END,
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_checkout_payment_receipt(
  text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_checkout_payment_receipt(
  text, text, text, text, text, text, text, text
) TO service_role;

COMMENT ON FUNCTION public.apply_checkout_payment_receipt(
  text, text, text, text, text, text, text, text
) IS
  'Applies one BOG receipt to a payment attempt. Creates one paid order only for a matching completed receipt. Does not create a second order.';

DO $migrate$
BEGIN
  IF to_regclass('public.order_notification_outbox') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.enqueue_order_notification_intents()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = public
      AS $body$
      DECLARE
        current_row jsonb := to_jsonb(NEW);
        previous_row jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
          VALUES (NEW.id, 'order_received', 'email')
          ON CONFLICT (order_id, event_type, channel) DO NOTHING;

          IF NEW.payment_status = 'paid' THEN
            INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
            VALUES
              (NEW.id, 'payment_confirmed', 'email'),
              (NEW.id, 'admin_paid_order_notification', 'email')
            ON CONFLICT (order_id, event_type, channel) DO NOTHING;
          END IF;

          RETURN NEW;
        END IF;

        IF TG_OP = 'UPDATE'
           AND NEW.payment_status = 'paid'
           AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
          INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
          VALUES
            (NEW.id, 'payment_confirmed', 'email'),
            (NEW.id, 'admin_paid_order_notification', 'email')
          ON CONFLICT (order_id, event_type, channel) DO NOTHING;
        END IF;

        IF TG_OP = 'UPDATE'
           AND COALESCE(current_row->>'contract_confirmed_at', '') <> ''
           AND COALESCE(previous_row->>'contract_confirmed_at', '') = ''
           AND NEW.payment_status = 'paid' THEN
          INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
          VALUES (NEW.id, 'contract_confirmed', 'email')
          ON CONFLICT (order_id, event_type, channel) DO NOTHING;
        END IF;

        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END
$migrate$;

CREATE OR REPLACE FUNCTION public.prevent_unsafe_online_cancel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.payment_method = 'online'
     AND NEW.status = 'cancelled'
     AND OLD.status IS DISTINCT FROM 'cancelled'
     AND (
       OLD.payment_status IN ('pending', 'paid', 'refund_pending', 'refunded')
       OR NULLIF(btrim(OLD.payment_provider_order_id), '') IS NOT NULL
       OR COALESCE(OLD.bog_create_order_attempted, false)
     )
  THEN
    RAISE EXCEPTION 'payment:online_cancel_blocked' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_prevent_unsafe_online_cancel ON public.orders;

CREATE TRIGGER orders_prevent_unsafe_online_cancel
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_unsafe_online_cancel();

COMMENT ON FUNCTION public.prevent_unsafe_online_cancel() IS
  'Blocks cancel when an online payment is in progress, paid, or a bank create was attempted without a confirmed result. pay_at_pickup is unchanged. Does not restore stock by itself.';

CREATE TABLE IF NOT EXISTS public.payment_attempt_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_attempt_id uuid NOT NULL REFERENCES public.payment_attempts (id),
  action text NOT NULL,
  actor_label text NOT NULL,
  reason text NOT NULL,
  evidence text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  notified_at timestamptz NULL,
  CONSTRAINT payment_attempt_actions_action_check CHECK (
    action IN ('operator_release', 'review_escalated', 'late_payment_recorded')
  ),
  CONSTRAINT payment_attempt_actions_actor_check CHECK (char_length(btrim(actor_label)) >= 2),
  CONSTRAINT payment_attempt_actions_reason_check CHECK (char_length(btrim(reason)) >= 2),
  CONSTRAINT payment_attempt_actions_evidence_check CHECK (char_length(btrim(evidence)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS payment_attempt_actions_one_review_uidx
  ON public.payment_attempt_actions (payment_attempt_id)
  WHERE action = 'review_escalated';

ALTER TABLE public.payment_attempts
  ADD COLUMN IF NOT EXISTS bank_request text;

COMMENT ON COLUMN public.payment_attempts.bank_request IS
  'Exact first Create Order body. Replay posts this text unchanged. Null means replay must not invent a body.';

ALTER TABLE public.payment_attempt_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_attempt_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payment_attempt_actions TO service_role;

CREATE OR REPLACE FUNCTION public.remember_payment_attempt_request(
  p_attempt_id uuid,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt public.payment_attempts%ROWTYPE;
BEGIN
  IF p_body IS NULL OR char_length(p_body) < 2 OR char_length(p_body) > 20000 THEN
    RAISE EXCEPTION 'payment:invalid_request_body' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment:order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.bank_request IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_stored', 'attempt_id', v_attempt.id);
  END IF;

  UPDATE public.payment_attempts
  SET bank_request = p_body,
      updated_at = clock_timestamp()
  WHERE id = v_attempt.id
    AND bank_request IS NULL
    AND status IN ('prepared', 'sending', 'awaiting');

  RETURN jsonb_build_object('result', 'stored', 'attempt_id', v_attempt.id);
END;
$$;

REVOKE ALL ON FUNCTION public.remember_payment_attempt_request(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remember_payment_attempt_request(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.escalate_unresolved_payment_attempts(
  p_older_than interval
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt_id uuid;
  v_count integer := 0;
BEGIN
  -- Backstop after unresolved bank-in-flight age. BOG Create Order ttl max is
  -- 1440 minutes; this interval is not a stock-hold policy. Release inventory
  -- and keep the attempt for finance. Late completed → quarantine.
  IF p_older_than IS NULL OR p_older_than < interval '1 hour' THEN
    RAISE EXCEPTION 'payment:invalid_review_interval' USING ERRCODE = 'P0001';
  END IF;

  FOR v_attempt_id IN
    SELECT payment_attempts.id
    FROM public.payment_attempts
    WHERE (
        (
          payment_attempts.status IN ('sending', 'awaiting')
          AND payment_attempts.created_at <= clock_timestamp() - p_older_than
        )
        OR (
          payment_attempts.status = 'needs_review'
          AND EXISTS (
            SELECT 1
            FROM public.checkout_items
            WHERE checkout_items.payment_attempt_id = payment_attempts.id
              AND checkout_items.reservation_status = 'held'
          )
        )
      )
    ORDER BY payment_attempts.created_at, payment_attempts.id
    FOR UPDATE OF payment_attempts
  LOOP
    PERFORM public.checkout_release_held(v_attempt_id);

    UPDATE public.payment_attempts
    SET status = 'rejected',
        review_required = true,
        updated_at = clock_timestamp()
    WHERE id = v_attempt_id
      AND status IN ('sending', 'awaiting', 'needs_review');

    INSERT INTO public.payment_attempt_actions (
      payment_attempt_id,
      action,
      actor_label,
      reason,
      evidence
    )
    VALUES (
      v_attempt_id,
      'review_escalated',
      'system',
      'unresolved_payment_attempt',
      'reservation_released'
    )
    ON CONFLICT (payment_attempt_id) WHERE action = 'review_escalated' DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.escalate_unresolved_payment_attempts(interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_unresolved_payment_attempts(interval) TO service_role;

CREATE OR REPLACE FUNCTION public.release_payment_attempt_by_operator(
  p_attempt_id uuid,
  p_actor_label text,
  p_reason text,
  p_evidence text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt public.payment_attempts%ROWTYPE;
  v_released integer;
BEGIN
  IF char_length(btrim(COALESCE(p_actor_label, ''))) < 2
     OR char_length(btrim(COALESCE(p_reason, ''))) < 2
     OR char_length(btrim(COALESCE(p_evidence, ''))) < 2 THEN
    RAISE EXCEPTION 'payment:operator_evidence_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment:order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_attempt.status = 'succeeded' OR v_attempt.bog_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment:operator_release_blocked' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payment_events
    WHERE payment_attempt_id = v_attempt.id
      AND receipt_status = 'completed'
  ) THEN
    RAISE EXCEPTION 'payment:operator_release_blocked' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.checkout_items
    WHERE payment_attempt_id = v_attempt.id
      AND reservation_status = 'held'
  ) THEN
    RETURN jsonb_build_object(
      'result', 'already_released',
      'attempt_id', v_attempt.id,
      'released_lines', 0
    );
  END IF;

  v_released := public.checkout_release_held(v_attempt.id);

  UPDATE public.payment_attempts
  SET status = 'rejected',
      review_required = true,
      updated_at = clock_timestamp()
  WHERE id = v_attempt.id
    AND status IN ('prepared', 'sending', 'awaiting', 'needs_review');

  INSERT INTO public.payment_attempt_actions (
    payment_attempt_id,
    action,
    actor_label,
    reason,
    evidence
  )
  VALUES (
    v_attempt.id,
    'operator_release',
    btrim(p_actor_label),
    btrim(p_reason),
    btrim(p_evidence)
  );

  RETURN jsonb_build_object(
    'result', 'released',
    'attempt_id', v_attempt.id,
    'released_lines', v_released
  );
END;
$$;

REVOKE ALL ON FUNCTION public.release_payment_attempt_by_operator(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_payment_attempt_by_operator(uuid, text, text, text) TO service_role;

COMMIT;
