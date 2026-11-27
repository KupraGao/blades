-- Restore stock for three pending test orders, then delete those orders.
-- Manual SQL Editor execution only. Do not run from the app.
-- Prepared 2026-11-28 for Production project blades, ref kkdbbhddjfcacvtlitmw.
-- Requires a separate approval from the cancelled-order delete.
-- Do not run until a backup taken after the read is confirmed.
--
-- Approved stock increase, and only this increase:
--   Benchmade 581BK-04 Barrage
--     9fedb485-b7b3-4d96-bf94-91dd558059e7  +1  (order 10006)
--   test product
--     32dad67f-5fcf-4aff-a20c-18077c3ee6cd  +1  (order 10007)
--   Microtech Hera II Mini
--     dbbfd04d-2673-430b-9636-5ee07f9fc6b8  +1  (order 10022)
--
-- The other eleven units of "test product" belong to attempted orders and
-- stay reserved. Cancelled orders are not increased. A second run cannot
-- match the expected rows, so it aborts before another stock update.
--
-- Orders 10008-10021 and 10023 stay. They are marked
-- bog_create_order_attempted and have no provider payment id.

BEGIN;

DO $$
DECLARE
  v_pending integer;
  v_uncertain integer;
  v_mismatch integer;
BEGIN
  PERFORM 1
  FROM public.orders
  FOR UPDATE;

  PERFORM 1
  FROM public.products
  WHERE id IN (
    '9fedb485-b7b3-4d96-bf94-91dd558059e7'::uuid,
    '32dad67f-5fcf-4aff-a20c-18077c3ee6cd'::uuid,
    'dbbfd04d-2673-430b-9636-5ee07f9fc6b8'::uuid
  )
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.orders
    WHERE order_number IS NULL
       OR order_number < 10001
       OR order_number > 10023
       OR payment_status IS DISTINCT FROM 'unpaid'
       OR payment_provider_order_id IS NOT NULL
       OR payment_transaction_id IS NOT NULL
       OR paid_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'restore_test_orders:snapshot_mismatch' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.payment_events) THEN
    RAISE EXCEPTION 'restore_test_orders:payment_events_present' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_uncertain
  FROM public.orders
  WHERE order_number IN (
      10008, 10009, 10010, 10011, 10012, 10013, 10014, 10015,
      10016, 10017, 10018, 10019, 10020, 10021, 10023
    )
    AND status = 'pending'
    AND payment_status = 'unpaid'
    AND payment_method = 'online'
    AND bog_create_order_attempted = true
    AND payment_provider_order_id IS NULL;

  IF v_uncertain <> 15 THEN
    RAISE EXCEPTION 'restore_test_orders:uncertain_set_changed' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_pending
  FROM public.orders
  WHERE order_number IN (10006, 10007, 10022)
    AND status = 'pending'
    AND payment_status = 'unpaid'
    AND bog_create_order_attempted = false
    AND payment_provider_order_id IS NULL
    AND payment_transaction_id IS NULL
    AND paid_at IS NULL;

  IF v_pending <> 3 THEN
    RAISE EXCEPTION 'restore_test_orders:pending_set_changed' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_mismatch
  FROM (
    SELECT expected.product_id, expected.quantity
    FROM (
      VALUES
        ('9fedb485-b7b3-4d96-bf94-91dd558059e7'::uuid, 1),
        ('32dad67f-5fcf-4aff-a20c-18077c3ee6cd'::uuid, 1),
        ('dbbfd04d-2673-430b-9636-5ee07f9fc6b8'::uuid, 1)
    ) AS expected(product_id, quantity)
    FULL OUTER JOIN (
      SELECT item.product_id, SUM(item.quantity)::integer AS quantity
      FROM public.order_items AS item
      JOIN public.orders AS checkout_order ON checkout_order.id = item.order_id
      WHERE checkout_order.order_number IN (10006, 10007, 10022)
      GROUP BY item.product_id
    ) AS actual USING (product_id)
    WHERE expected.quantity IS DISTINCT FROM actual.quantity
       OR expected.product_id IS NULL
       OR actual.product_id IS NULL
  ) AS difference;

  IF v_mismatch <> 0 THEN
    RAISE EXCEPTION 'restore_test_orders:stock_delta_mismatch' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.products
    WHERE id IN (
      '9fedb485-b7b3-4d96-bf94-91dd558059e7'::uuid,
      '32dad67f-5fcf-4aff-a20c-18077c3ee6cd'::uuid,
      'dbbfd04d-2673-430b-9636-5ee07f9fc6b8'::uuid
    )
      AND stock IS NULL
  ) THEN
    RAISE EXCEPTION 'restore_test_orders:null_stock' USING ERRCODE = 'P0001';
  END IF;
END $$;

UPDATE public.products AS product
SET stock = product.stock + expected.quantity
FROM (
  VALUES
    ('9fedb485-b7b3-4d96-bf94-91dd558059e7'::uuid, 1),
    ('32dad67f-5fcf-4aff-a20c-18077c3ee6cd'::uuid, 1),
    ('dbbfd04d-2673-430b-9636-5ee07f9fc6b8'::uuid, 1)
) AS expected(product_id, quantity)
WHERE product.id = expected.product_id
  AND product.stock IS NOT NULL;

DELETE FROM public.payment_events
WHERE order_id IN (
  SELECT id FROM public.orders WHERE order_number IN (10006, 10007, 10022)
);

DELETE FROM public.order_items
WHERE order_id IN (
  SELECT id FROM public.orders WHERE order_number IN (10006, 10007, 10022)
);

DELETE FROM public.orders
WHERE order_number IN (10006, 10007, 10022)
  AND status = 'pending'
  AND payment_status = 'unpaid'
  AND bog_create_order_attempted = false
  AND payment_provider_order_id IS NULL;

DO $$
DECLARE
  v_updated integer;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.orders
    WHERE order_number IN (10006, 10007, 10022)
  ) THEN
    RAISE EXCEPTION 'restore_test_orders:pending_rows_remain' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.order_items AS item
    WHERE NOT EXISTS (
      SELECT 1 FROM public.orders AS checkout_order WHERE checkout_order.id = item.order_id
    )
  ) THEN
    RAISE EXCEPTION 'restore_test_orders:orphan_items' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_updated
  FROM public.products
  WHERE (
    id = '9fedb485-b7b3-4d96-bf94-91dd558059e7'::uuid AND stock = 2
  ) OR (
    id = '32dad67f-5fcf-4aff-a20c-18077c3ee6cd'::uuid AND stock = 4
  ) OR (
    id = 'dbbfd04d-2673-430b-9636-5ee07f9fc6b8'::uuid AND stock = 1
  );

  IF v_updated <> 3 THEN
    RAISE EXCEPTION 'restore_test_orders:stock_result_mismatch' USING ERRCODE = 'P0001';
  END IF;
END $$;

COMMIT;
