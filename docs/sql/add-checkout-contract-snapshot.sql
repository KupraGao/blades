-- Checkout contract snapshot and price check.
-- Manual execution in the Supabase SQL Editor. Do NOT auto-run from the app.
-- Not applied to Production. The isolated checkout test project may run it
-- only as a separately approved action. Do not backfill old orders.
--
-- Run docs/sql/add-order-notification-outbox.sql first. This file does not
-- read that table, so the reverse order still applies, but orders created
-- between the two runs are not covered by the notification trigger.
-- The terms_versions row stores the full 2026-11-27 text. The immutability
-- trigger rejects later changes. Do not replace it with the live site text.
--
-- Adds nullable order columns and an immutable terms_versions row, then
-- replaces the existing 10-argument create_checkout_order body.
-- The argument list stays the same, so the deployed 10-argument call still
-- matches. Confirmed prices and the terms version travel inside p_items.
-- A matching idempotency key still returns the existing order before the
-- new-order checks, including a historical pay_at_pickup order.
-- A new pay_at_pickup insert is rejected. A new order requires an email,
-- the current terms version, and confirmed prices that match the locked
-- prices. Stock is not decremented when that comparison fails.
-- Production must not run this file until that run is explicitly approved.
-- The original applied definition remains docs/sql/create-checkout-order.sql.
--
-- One transaction creates the order, its item snapshots, and the stock
-- decrement. A raised error rolls the whole function call back.
-- Prices, totals, stock, and status are read or set here, never taken from
-- the client. user_id is whatever the server action resolved from the session.
-- Guest checkout passes NULL. EXECUTE is limited to service_role.
--
-- Two overloads share one implementation:
--   9 arguments: compatibility wrapper. It passes a NULL checkout key.
--   10 arguments: p_idempotency_key uuid, with no default, so PostgREST
--   cannot confuse it with the 9-argument call.
--   Commit b8d7bf8, deployed to Vercel Production, calls the 10-argument
--   overload.
-- NULL key keeps the previous insert and does not read or write
-- idempotency_key / idempotency_fingerprint.
-- A non-NULL key requires the columns and
-- orders_idempotency_key_uidx from docs/sql/add-checkout-idempotency.sql.
-- Production orders #10003 and #10004 were created and verified in the
-- Production database.
--
-- p_idempotency_key is the checkout submission identity.
-- It is not the Bank of Georgia Idempotency-Key and it is not
-- payment_provider_order_id. The fingerprint is derived here from
-- normalized fields. The client cannot supply it.
-- BOG payment integration is not implemented.
--
-- orders.id and orders.order_number are omitted so their defaults apply:
-- gen_random_uuid() and nextval('orders_order_number_seq').
-- Delivery minimum is 150 GEL and must stay aligned with
-- DELIVERY_MIN_SUBTOTAL_GEL in src/lib/orders/delivery-rules.ts.
-- NULL product stock is unavailable.

BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS currency text,
  ADD COLUMN IF NOT EXISTS delivery_fee numeric,
  ADD COLUMN IF NOT EXISTS contract_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS contract_confirmed_by uuid;

COMMENT ON COLUMN public.orders.terms_version IS
  'Terms version accepted by a new checkout. NULL on orders created before this column.';
COMMENT ON COLUMN public.orders.terms_accepted_at IS
  'Server time of that acceptance. NULL when terms_version is NULL.';
COMMENT ON COLUMN public.orders.currency IS
  'Currency of a new checkout total. NULL on older orders; do not invent GEL for them.';
COMMENT ON COLUMN public.orders.delivery_fee IS
  'Delivery charge stored for a new checkout. NULL on older orders.';
COMMENT ON COLUMN public.orders.contract_confirmed_at IS
  'When an admin accepted a paid order as a contract. NULL until that act.';
COMMENT ON COLUMN public.orders.contract_confirmed_by IS
  'auth.users id of the admin who accepted the contract.';

CREATE TABLE IF NOT EXISTS public.terms_versions (
  version text PRIMARY KEY,
  body_ka text NOT NULL,
  body_en text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION public.prevent_terms_version_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'terms_version_immutable' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS terms_versions_immutable ON public.terms_versions;
CREATE TRIGGER terms_versions_immutable
  BEFORE UPDATE OR DELETE ON public.terms_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_terms_version_mutation();

INSERT INTO public.terms_versions (version, body_ka, body_en)
SELECT
  '2026-11-27',
  $terms_ka$ეს პირობები ვრცელდება Blades.ge-ით საქონლის შეძენაზე. პირობები ხელმისაწვდომია ქართულად და ინგლისურად. მოქმედებს საქართველოს კანონმდებლობა და მომხმარებელს უნარჩუნდება კანონის სავალდებულო უფლებები.

საქონლის ძირითადი მახასიათებლები მითითებულია პროდუქტის გვერდზე. ფასები მითითებულია ლარში (GEL). მოვაჭრე დღგ-ის გადამხდელი არ არის. შეკვეთის გაგზავნამდე გადაამოწმეთ საქონელი, რაოდენობა, საბოლოო ფასი, შეკვეთის მიღების გზა და გადახდის მეთოდი. მანამდე შეგიძლიათ შეცვალოთ თქვენი მონაცემები და კალათა. მიმდინარე ფასი და ხელმისაწვდომობა მოწმდება შეკვეთის გაფორმებისას. თუ მარაგის ამოწურვის გამო საქონლის მიწოდება შეუძლებელია, დაუყოვნებლივ გაცნობებთ და კანონით გათვალისწინებულ შემთხვევაში დაგიბრუნებთ გადახდილ თანხას. შეთანხმებული პირობების შეცვლას მხარეთა მკაფიოდ გამოხატული თანხმობა სჭირდება.

შეკვეთის გაფორმება შეგიძლიათ სტუმრის რეჟიმით ან მომხმარებლის ანგარიშით. მიუთითეთ ზუსტი საკონტაქტო მონაცემები. ონლაინ დაჯავშნისა და ინდივიდუალური გრავირების მომსახურება არ გვაქვს.

ახალი შეკვეთის გადახდა ონლაინ ხდება, მათ შორის მაშინ, როცა ნივთს მაღაზიაში იღებთ. მიტანა და თვითგატანა ნივთის მიღების გზებია. კატალოგი ოფერტზე მოწვევაა. შეკვეთის ღილაკი ქმნის გადახდის ვალდებულებას და თქვენს შეთავაზებას. გადახდა დადასტურებულად ითვლება მხოლოდ ბანკის სერვერული მტკიცებულებით და ეს ხელშეკრულების დადებას არ ნიშნავს. ნასყიდობის ხელშეკრულება იდება მაშინ, როცა მაღაზია გადახდილ შეკვეთას ადასტურებს. თუ შეთავაზება არ იქნა მიღებული, თანხა დაბრუნებულად არ ჩაითვლება, სანამ ბანკი დაბრუნებას არ დაადასტურებს.

კანონით გათვალისწინებულ შემთხვევებში შეგიძლიათ დისტანციურ ნასყიდობაზე უარი თქვათ მიზეზის გარეშე, მიღებიდან 14 კალენდარულ დღეში. ონლაინ დადებული ხელშეკრულება დისტანციურად რჩება, მიუხედავად თვითგატანისა. ფიზიკურ მაღაზიაში შეძენილი უნაკლო ნივთის დაბრუნება შეგიძლიათ შეძენიდან 2 კალენდარულ დღეში, თუ ნივთი გამოუყენებელი და დაუზიანებელია და გაქვთ შეძენის დამადასტურებელი საბუთი. ნაკლიან საქონელზე ცალკე მოქმედებს კანონისმიერი გარანტია.$terms_ka$,
  $terms_en$These terms apply to purchases of goods through Blades.ge. They are available in Georgian and English. Georgian law applies and consumers retain their mandatory rights under that law.

The main characteristics of goods appear on the product page. Prices are in Georgian lari (GEL). The trader is not VAT-registered. Before submitting your order, review the goods, quantities, total payable, fulfilment option and payment method. You can correct your details and cart contents before submitting. Current prices and availability are checked at Checkout. If we cannot supply goods because they are out of stock, we will inform you immediately and reimburse any amount paid where the law requires. Changing agreed terms requires the parties’ express agreement.

You can check out as a guest or use a customer account. Provide accurate contact details. We do not offer online reservations or custom engraving.

New orders are paid online, including when you collect the goods at the shop. Delivery and pickup are ways to receive the goods. The catalog is an invitation to make an offer. The order button creates an obligation to pay and is your offer. Payment is confirmed only by the bank's server evidence and does not conclude the contract. The sales contract is concluded when the store accepts the paid order. If the offer is not accepted, the amount is not treated as refunded until the bank confirms the refund.

Where the law grants the right, you may withdraw from a distance sale without giving a reason within 14 calendar days after receiving the goods. A contract concluded online remains a distance contract if you collect the goods. You can return a fault-free item purchased in the shop within 2 calendar days if it is unused and undamaged and you have proof of purchase. Statutory protections for faulty goods apply separately.$terms_en$
WHERE NOT EXISTS (
  SELECT 1 FROM public.terms_versions WHERE version = '2026-11-27'
);



CREATE OR REPLACE FUNCTION public.create_checkout_order(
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
  new_order_id uuid;
  updated_count integer;
  v_fingerprint text;
  v_fingerprint_items jsonb;
  v_existing_order_id uuid;
  v_existing_fingerprint text;
  v_confirmed_prices jsonb := '{}'::jsonb;
  v_confirmed_total numeric;
  v_terms_version text;
  v_item_price numeric;
  v_item_total numeric;
  v_delivery_fee numeric := 0;
  v_price_index integer;
BEGIN
  IF p_idempotency_key IS NOT NULL
     AND p_idempotency_key::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'checkout:invalid_idempotency_key' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'checkout:invalid_fulfillment' USING ERRCODE = 'P0001';
  END IF;

  IF p_payment_method NOT IN ('online', 'pay_at_pickup') THEN
    RAISE EXCEPTION 'checkout:invalid_payment' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method = 'delivery' AND p_payment_method <> 'online' THEN
    RAISE EXCEPTION 'checkout:invalid_payment_combination' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method = 'pickup'
     AND p_payment_method NOT IN ('online', 'pay_at_pickup') THEN
    RAISE EXCEPTION 'checkout:invalid_payment_combination' USING ERRCODE = 'P0001';
  END IF;

  v_customer_name := btrim(COALESCE(p_customer_name, ''));
  IF v_customer_name = '' THEN
    RAISE EXCEPTION 'checkout:invalid_customer_name_required' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_customer_name) < 2 THEN
    RAISE EXCEPTION 'checkout:invalid_customer_name_min' USING ERRCODE = 'P0001';
  END IF;

  v_customer_phone := btrim(COALESCE(p_customer_phone, ''));
  IF v_customer_phone = '' THEN
    RAISE EXCEPTION 'checkout:invalid_phone_required' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_customer_phone) < 9 THEN
    RAISE EXCEPTION 'checkout:invalid_phone' USING ERRCODE = 'P0001';
  END IF;

  v_customer_email := NULLIF(btrim(COALESCE(p_customer_email, '')), '');
  IF v_customer_email IS NOT NULL
     AND v_customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'checkout:invalid_email' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment_method = 'pickup' THEN
    v_customer_address := NULL;
  ELSE
    v_customer_address := btrim(COALESCE(p_customer_address, ''));
    IF v_customer_address = '' THEN
      RAISE EXCEPTION 'checkout:invalid_address_required' USING ERRCODE = 'P0001';
    END IF;
    IF char_length(v_customer_address) < 5 THEN
      RAISE EXCEPTION 'checkout:invalid_address_min' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_customer_note := NULLIF(btrim(COALESCE(p_customer_note, '')), '');

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'checkout:empty_cart' USING ERRCODE = 'P0001';
  END IF;

  FOR item IN
    SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(item) <> 'object'
       OR jsonb_typeof(item -> 'product_id') <> 'string'
       OR btrim(item ->> 'product_id') = '' THEN
      RAISE EXCEPTION 'checkout:invalid_product_id' USING ERRCODE = 'P0001';
    END IF;

    BEGIN
      product_id := btrim(item ->> 'product_id')::uuid;
    EXCEPTION
      WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'checkout:invalid_product_id' USING ERRCODE = 'P0001';
    END;

    IF jsonb_typeof(item -> 'quantity') <> 'number' THEN
      RAISE EXCEPTION 'checkout:invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    raw_quantity := (item ->> 'quantity')::numeric;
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

  -- Same checkout key is resolved before any product or stock check.
  -- A committed order is returned even when that stock is later gone.
  -- Prices and stock are not part of the fingerprint: they are server
  -- state at insert time, not the identity of the repeated request.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'product_id', item_key::text,
          'quantity', item_quantity
        )
        ORDER BY item_key
      ),
      '[]'::jsonb
    )
    INTO v_fingerprint_items
    FROM (
      SELECT key::uuid AS item_key,
             (quantities ->> key)::integer AS item_quantity
      FROM jsonb_object_keys(quantities) AS key
    ) normalized_items;

    v_fingerprint := jsonb_build_object(
      'v', 1,
      'customer_name', v_customer_name,
      'customer_phone', v_customer_phone,
      'customer_email', v_customer_email,
      'customer_address', v_customer_address,
      'customer_note', v_customer_note,
      'fulfillment_method', p_fulfillment_method,
      'payment_method', p_payment_method,
      'user_id', p_user_id,
      'items', v_fingerprint_items
    )::text;

    PERFORM pg_advisory_xact_lock(
      hashtext('public.create_checkout_order'),
      hashtext(p_idempotency_key::text)
    );

    SELECT existing_order.id, existing_order.idempotency_fingerprint
    INTO v_existing_order_id, v_existing_fingerprint
    FROM public.orders AS existing_order
    WHERE existing_order.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing_fingerprint IS NOT DISTINCT FROM v_fingerprint THEN
        RETURN jsonb_build_object(
          'success', true,
          'order_id', v_existing_order_id
        );
      END IF;

      RAISE EXCEPTION 'checkout:idempotency_conflict' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- New orders only. A matching historical row has already been returned.
  IF p_payment_method = 'pay_at_pickup' THEN
    RAISE EXCEPTION 'checkout:invalid_payment' USING ERRCODE = 'P0001';
  END IF;

  IF v_customer_email IS NULL THEN
    RAISE EXCEPTION 'checkout:email_required' USING ERRCODE = 'P0001';
  END IF;

  FOR locked_product IN
    SELECT
      p.id,
      btrim(p.title) AS title,
      p.price,
      p.sale_price,
      p.stock
    FROM public.products p
    WHERE p.id = ANY (product_ids)
    ORDER BY p.id
    FOR UPDATE OF p
  LOOP
    line_quantity := (quantities ->> locked_product.id::text)::integer;
    line_title := COALESCE(locked_product.title, '');

    IF line_quantity IS NULL OR line_quantity <= 0 THEN
      RAISE EXCEPTION 'checkout:invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    IF locked_product.stock IS NULL THEN
      RAISE EXCEPTION '%',
        format('checkout:null_stock|%s', line_title)
        USING ERRCODE = 'P0001';
    END IF;

    IF locked_product.price IS NULL OR locked_product.price < 0 THEN
      RAISE EXCEPTION '%',
        format('checkout:invalid_price|%s', line_title)
        USING ERRCODE = 'P0001';
    END IF;

    IF line_title = '' THEN
      RAISE EXCEPTION 'checkout:empty_title' USING ERRCODE = 'P0001';
    END IF;

    IF locked_product.stock < line_quantity THEN
      RAISE EXCEPTION '%',
        format('checkout:insufficient_stock|%s', line_title)
        USING ERRCODE = 'P0001';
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

  -- Compare the prices the customer confirmed with the locked prices
  -- before any order row or stock change.
  v_confirmed_total := NULL;
  v_terms_version := NULL;
  FOR item IN
    SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    BEGIN
      v_item_price := (item ->> 'confirmed_unit_price')::numeric;
      v_item_total := (item ->> 'confirmed_order_total')::numeric;
    EXCEPTION
      WHEN others THEN
        RAISE EXCEPTION 'checkout:price_not_confirmed' USING ERRCODE = 'P0001';
    END;

    IF v_item_price IS NULL OR v_item_total IS NULL THEN
      RAISE EXCEPTION 'checkout:price_not_confirmed' USING ERRCODE = 'P0001';
    END IF;

    product_id := btrim(item ->> 'product_id')::uuid;
    IF v_confirmed_prices ? product_id::text
       AND (v_confirmed_prices ->> product_id::text)::numeric IS DISTINCT FROM v_item_price THEN
      RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
    END IF;
    v_confirmed_prices := v_confirmed_prices || jsonb_build_object(product_id::text, v_item_price);

    IF v_confirmed_total IS NULL THEN
      v_confirmed_total := v_item_total;
    ELSIF v_confirmed_total IS DISTINCT FROM v_item_total THEN
      RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
    END IF;

    IF v_terms_version IS NULL THEN
      v_terms_version := NULLIF(btrim(COALESCE(item ->> 'terms_version', '')), '');
    ELSIF v_terms_version IS DISTINCT FROM NULLIF(btrim(COALESCE(item ->> 'terms_version', '')), '') THEN
      RAISE EXCEPTION 'checkout:terms_version_invalid' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF v_terms_version IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.terms_versions WHERE version = v_terms_version
  ) THEN
    RAISE EXCEPTION 'checkout:terms_version_invalid' USING ERRCODE = 'P0001';
  END IF;

  v_price_index := 1;
  WHILE v_price_index <= locked_count LOOP
    IF NOT (v_confirmed_prices ? ids[v_price_index]::text)
       OR (v_confirmed_prices ->> ids[v_price_index]::text)::numeric
          IS DISTINCT FROM unit_prices[v_price_index] THEN
      RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
    END IF;
    v_price_index := v_price_index + 1;
  END LOOP;

  IF v_confirmed_total IS DISTINCT FROM (subtotal + v_delivery_fee) THEN
    RAISE EXCEPTION 'checkout:price_changed' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NULL THEN
    INSERT INTO public.orders (
      customer_name,
      customer_phone,
      customer_email,
      customer_address,
      customer_note,
      fulfillment_method,
      payment_method,
      payment_status,
      total_price,
      status,
      user_id,
      terms_version,
      terms_accepted_at,
      currency,
      delivery_fee
    )
    VALUES (
      v_customer_name,
      v_customer_phone,
      v_customer_email,
      v_customer_address,
      v_customer_note,
      p_fulfillment_method,
      p_payment_method,
      'unpaid',
      subtotal + v_delivery_fee,
      'pending',
      p_user_id,
      v_terms_version,
      clock_timestamp(),
      'GEL',
      v_delivery_fee
    )
    RETURNING id INTO new_order_id;
  ELSE
    BEGIN
      INSERT INTO public.orders (
        customer_name,
        customer_phone,
        customer_email,
        customer_address,
        customer_note,
        fulfillment_method,
        payment_method,
        payment_status,
        total_price,
        status,
        user_id,
        idempotency_key,
        idempotency_fingerprint,
        terms_version,
        terms_accepted_at,
        currency,
        delivery_fee
      )
      VALUES (
        v_customer_name,
        v_customer_phone,
        v_customer_email,
        v_customer_address,
        v_customer_note,
        p_fulfillment_method,
        p_payment_method,
        'unpaid',
        subtotal + v_delivery_fee,
        'pending',
        p_user_id,
        p_idempotency_key,
        v_fingerprint,
        v_terms_version,
        clock_timestamp(),
        'GEL',
        v_delivery_fee
      )
      RETURNING id INTO new_order_id;
    EXCEPTION
      WHEN unique_violation THEN
        SELECT existing_order.id, existing_order.idempotency_fingerprint
        INTO v_existing_order_id, v_existing_fingerprint
        FROM public.orders AS existing_order
        WHERE existing_order.idempotency_key = p_idempotency_key;

        IF NOT FOUND THEN
          RAISE;
        END IF;

        IF v_existing_fingerprint IS NOT DISTINCT FROM v_fingerprint THEN
          RETURN jsonb_build_object(
            'success', true,
            'order_id', v_existing_order_id
          );
        END IF;

        RAISE EXCEPTION 'checkout:idempotency_conflict' USING ERRCODE = 'P0001';
    END;
  END IF;

  INSERT INTO public.order_items (
    order_id,
    product_id,
    product_title,
    product_price,
    quantity
  )
  SELECT
    new_order_id,
    snapshot.product_id,
    snapshot.product_title,
    snapshot.product_price,
    snapshot.quantity
  FROM unnest(ids, titles, unit_prices, line_quantities)
    AS snapshot(product_id, product_title, product_price, quantity);

  UPDATE public.products AS product
  SET stock = product.stock - requested.quantity
  FROM unnest(ids, line_quantities) AS requested(product_id, quantity)
  WHERE product.id = requested.product_id
    AND product.stock IS NOT NULL
    AND product.stock >= requested.quantity;

  GET DIAGNOSTICS updated_count = ROW_COUNT;

  IF updated_count <> locked_count THEN
    RAISE EXCEPTION 'checkout:stock_update_failed' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', new_order_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) FROM anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) TO service_role;

COMMENT ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb, uuid
) IS
  'Atomically creates a pending unpaid checkout order, item snapshots, and stock decrement. p_idempotency_key is the checkout submission identity, not a bank payment key. NULL key keeps the previous create behavior. service_role only.';

CREATE OR REPLACE FUNCTION public.create_checkout_order(
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_customer_address text,
  p_customer_note text,
  p_fulfillment_method text,
  p_payment_method text,
  p_user_id uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RETURN public.create_checkout_order(
    p_customer_name,
    p_customer_phone,
    p_customer_email,
    p_customer_address,
    p_customer_note,
    p_fulfillment_method,
    p_payment_method,
    p_user_id,
    p_items,
    NULL::uuid
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb
) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb
) FROM anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb
) TO service_role;

COMMENT ON FUNCTION public.create_checkout_order(
  text, text, text, text, text, text, text, uuid, jsonb
) IS
  'Compatibility overload for callers that do not send a checkout idempotency key. Delegates with NULL. service_role only.';

COMMIT;
