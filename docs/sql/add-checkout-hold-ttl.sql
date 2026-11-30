-- Checkout selection hold TTL (5 minutes).
-- Additive to add-checkout-lifecycle.sql. Safe to re-run.
-- Apply on isolated TEST before Production. Does not change physical stock semantics:
-- reserved_quantity only; stock decreases only on consume after paid receipt.

BEGIN;

ALTER TABLE public.payment_attempts
  ADD COLUMN IF NOT EXISTS hold_expires_at timestamptz;

COMMENT ON COLUMN public.payment_attempts.hold_expires_at IS
  'Server clock deadline for prepared+unsent selection holds. Bank-attempted rows are not expired by this timer alone.';

CREATE INDEX IF NOT EXISTS payment_attempts_hold_expires_idx
  ON public.payment_attempts (hold_expires_at)
  WHERE status = 'prepared'
    AND dispatch_state = 'unsent'
    AND hold_expires_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.release_expired_checkout_holds()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt record;
  v_count integer := 0;
BEGIN
  FOR v_attempt IN
    SELECT id
    FROM public.payment_attempts
    WHERE status = 'prepared'
      AND dispatch_state = 'unsent'
      AND hold_expires_at IS NOT NULL
      AND hold_expires_at <= clock_timestamp()
    FOR UPDATE SKIP LOCKED
  LOOP
    IF public.checkout_claim_and_release_prepared_unsent(v_attempt.id) > 0
       OR NOT EXISTS (
         SELECT 1
         FROM public.payment_attempts AS attempt
         WHERE attempt.id = v_attempt.id
           AND attempt.status = 'prepared'
           AND attempt.dispatch_state = 'unsent'
       ) THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.release_expired_checkout_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_checkout_holds() TO service_role;

CREATE OR REPLACE FUNCTION public.release_checkout_selection_hold(p_idempotency_key uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_checkout public.checkouts%ROWTYPE;
  v_attempt public.payment_attempts%ROWTYPE;
  v_released integer := 0;
BEGIN
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'checkout:invalid_idempotency_key' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.release_expired_checkout_holds();

  SELECT *
  INTO v_checkout
  FROM public.checkouts
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'absent');
  END IF;

  IF v_checkout.status = 'completed' THEN
    RETURN jsonb_build_object('result', 'completed', 'checkout_id', v_checkout.id);
  END IF;

  SELECT *
  INTO v_attempt
  FROM public.payment_attempts
  WHERE checkout_id = v_checkout.id
    AND status IN ('prepared', 'sending', 'awaiting', 'needs_review')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'absent', 'checkout_id', v_checkout.id);
  END IF;

  -- Never blind-release a bank-touched attempt from client leave/timer alone.
  IF v_attempt.status IS DISTINCT FROM 'prepared'
     OR v_attempt.dispatch_state IS DISTINCT FROM 'unsent' THEN
    RETURN jsonb_build_object(
      'result', 'bank_active',
      'checkout_id', v_checkout.id,
      'attempt_id', v_attempt.id,
      'status', v_attempt.status
    );
  END IF;

  v_released := public.checkout_claim_and_release_prepared_unsent(v_attempt.id);
  IF v_released = 0 THEN
    RETURN jsonb_build_object(
      'result', 'bank_active',
      'checkout_id', v_checkout.id,
      'attempt_id', v_attempt.id,
      'status', 'sending'
    );
  END IF;

  RETURN jsonb_build_object(
    'result', 'released',
    'checkout_id', v_checkout.id,
    'attempt_id', v_attempt.id,
    'released_lines', v_released
  );
END;
$$;

REVOKE ALL ON FUNCTION public.release_checkout_selection_hold(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_checkout_selection_hold(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ensure_checkout_selection_hold(
  p_idempotency_key uuid,
  p_user_id uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_checkout public.checkouts%ROWTYPE;
  v_attempt public.payment_attempts%ROWTYPE;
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
  v_available integer;
  v_own integer;
  v_replace_attempt_id uuid := NULL;
  v_lines jsonb;
  v_hold_items text;
  v_existing_items text;
  v_terms text;
  v_expires timestamptz;
  v_has_checkout boolean := false;
BEGIN
  IF p_idempotency_key IS NULL
     OR p_idempotency_key::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'checkout:invalid_idempotency_key' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('public.ensure_checkout_selection_hold'),
    hashtext(p_idempotency_key::text)
  );

  PERFORM public.release_expired_checkout_holds();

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

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', key::uuid,
    'quantity', value::integer
  ) ORDER BY key::uuid), '[]'::jsonb)::text
  INTO v_hold_items
  FROM jsonb_each(quantities);

  SELECT *
  INTO v_checkout
  FROM public.checkouts
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    v_has_checkout := true;
    IF v_checkout.user_id IS NOT NULL
       AND v_checkout.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'checkout:forbidden' USING ERRCODE = 'P0001';
    END IF;
    IF v_checkout.status = 'completed' THEN
      RETURN jsonb_build_object(
        'result', 'already_paid',
        'checkout_id', v_checkout.id
      );
    END IF;

    SELECT *
    INTO v_attempt
    FROM public.payment_attempts
    WHERE checkout_id = v_checkout.id
      AND status IN ('prepared', 'sending', 'awaiting', 'needs_review')
    FOR UPDATE;

    IF FOUND THEN
      IF v_attempt.status IS DISTINCT FROM 'prepared'
         OR v_attempt.dispatch_state IS DISTINCT FROM 'unsent' THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'product_id', held_item.product_id,
          'quantity', held_item.quantity
        ) ORDER BY held_item.product_id), '[]'::jsonb)
        INTO v_lines
        FROM public.checkout_items AS held_item
        WHERE held_item.payment_attempt_id = v_attempt.id;

        RETURN jsonb_build_object(
          'result', 'bank_active',
          'checkout_id', v_checkout.id,
          'attempt_id', v_attempt.id,
          'expires_at', v_attempt.hold_expires_at,
          'lines', v_lines
        );
      END IF;

      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'product_id', held_item.product_id,
        'quantity', held_item.quantity
      ) ORDER BY held_item.product_id), '[]'::jsonb)::text
      INTO v_existing_items
      FROM public.checkout_items AS held_item
      WHERE held_item.payment_attempt_id = v_attempt.id
        AND held_item.reservation_status = 'held';

      IF v_existing_items = v_hold_items
         AND v_attempt.hold_expires_at IS NOT NULL
         AND v_attempt.hold_expires_at > clock_timestamp() THEN
        -- Reload / repeat: keep the original expires_at. Never extend.
        RETURN jsonb_build_object(
          'result', 'held',
          'checkout_id', v_checkout.id,
          'attempt_id', v_attempt.id,
          'expires_at', v_attempt.hold_expires_at,
          'lines', v_existing_items::jsonb
        );
      END IF;

      -- Defer release until after own-hold credit stock check (last unit).
      v_replace_attempt_id := v_attempt.id;
    END IF;
  END IF;

  SELECT version
  INTO v_terms
  FROM public.terms_versions
  ORDER BY version DESC
  LIMIT 1;

  IF v_terms IS NULL THEN
    RAISE EXCEPTION 'checkout:terms_version_invalid' USING ERRCODE = 'P0001';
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

    IF v_replace_attempt_id IS NOT NULL THEN
      SELECT COALESCE(held_item.quantity, 0)
      INTO v_own
      FROM public.checkout_items AS held_item
      WHERE held_item.payment_attempt_id = v_replace_attempt_id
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

  IF v_replace_attempt_id IS NOT NULL THEN
    IF public.checkout_claim_and_release_prepared_unsent(v_replace_attempt_id) = 0 THEN
      RETURN jsonb_build_object(
        'result', 'bank_active',
        'checkout_id', v_checkout.id,
        'attempt_id', v_replace_attempt_id,
        'expires_at', NULL,
        'lines', '[]'::jsonb
      );
    END IF;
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
      'Checkout Hold',
      '000000000',
      'checkout-hold@blades.local',
      NULL,
      NULL,
      'pickup',
      'online',
      v_terms,
      clock_timestamp()
    )
    RETURNING * INTO v_checkout;
  ELSE
    UPDATE public.checkouts
    SET user_id = COALESCE(p_user_id, user_id),
        updated_at = clock_timestamp()
    WHERE id = v_checkout.id
    RETURNING * INTO v_checkout;
  END IF;

  v_expires := clock_timestamp() + interval '5 minutes';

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
    jsonb_build_object('v', 'hold1', 'items', v_hold_items::jsonb)::text,
    v_expires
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
    'result', 'held',
    'checkout_id', v_checkout.id,
    'attempt_id', v_attempt.id,
    'expires_at', v_expires,
    'lines', v_lines
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_checkout_selection_hold(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_checkout_selection_hold(uuid, uuid, jsonb) TO service_role;

-- Claim must refuse expired prepared holds before bank send.
CREATE OR REPLACE FUNCTION public.claim_payment_attempt_send(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_attempt public.payment_attempts%ROWTYPE;
BEGIN
  PERFORM public.release_expired_checkout_holds();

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

COMMIT;
