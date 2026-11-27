-- Delete five cancelled test orders that have no recorded bank attempt.
-- Manual SQL Editor execution only. Do not run from the app.
-- Prepared 2026-11-28 for Production project blades, ref kkdbbhddjfcacvtlitmw.
-- Do not run until a backup taken after that read is confirmed.
--
-- This transaction does not change product stock. Those five orders are
-- already cancelled, so their quantities were restored by cancel_order or
-- release_unsent_online_order. Adding the quantities again would double stock.
--
-- It also does not delete the fifteen pending orders whose
-- bog_create_order_attempted flag is true. Those stay until each bank
-- result is known. Products, profiles, auth users, categories, brands,
-- and images are not modified.
--
-- The script aborts if the live rows no longer match this snapshot:
-- cancelled and not attempted: 10001, 10002, 10003, 10004, 10005.
-- Still present and attempted, with no provider id: 10008 through 10021
-- except 10022, plus 10023.

BEGIN;

DO $$
DECLARE
  v_cancelled integer;
  v_uncertain integer;
BEGIN
  PERFORM 1
  FROM public.orders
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
    RAISE EXCEPTION 'delete_test_orders:snapshot_mismatch' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.payment_events) THEN
    RAISE EXCEPTION 'delete_test_orders:payment_events_present' USING ERRCODE = 'P0001';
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
    AND payment_provider_order_id IS NULL
    AND payment_transaction_id IS NULL
    AND paid_at IS NULL;

  IF v_uncertain <> 15 THEN
    RAISE EXCEPTION 'delete_test_orders:uncertain_set_changed' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_cancelled
  FROM public.orders
  WHERE order_number IN (10001, 10002, 10003, 10004, 10005)
    AND status = 'cancelled'
    AND payment_status = 'unpaid'
    AND bog_create_order_attempted = false
    AND payment_provider_order_id IS NULL
    AND payment_transaction_id IS NULL
    AND paid_at IS NULL;

  IF v_cancelled <> 5 THEN
    RAISE EXCEPTION 'delete_test_orders:cancelled_set_changed' USING ERRCODE = 'P0001';
  END IF;
END $$;

DELETE FROM public.payment_events
WHERE order_id IN (
  SELECT id
  FROM public.orders
  WHERE order_number IN (10001, 10002, 10003, 10004, 10005)
);

DELETE FROM public.order_items
WHERE order_id IN (
  SELECT id
  FROM public.orders
  WHERE order_number IN (10001, 10002, 10003, 10004, 10005)
);

DELETE FROM public.orders
WHERE order_number IN (10001, 10002, 10003, 10004, 10005)
  AND status = 'cancelled'
  AND bog_create_order_attempted = false
  AND payment_provider_order_id IS NULL
  AND payment_status = 'unpaid';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.orders
    WHERE order_number IN (10001, 10002, 10003, 10004, 10005)
  ) THEN
    RAISE EXCEPTION 'delete_test_orders:cancelled_rows_remain' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.order_items AS item
    WHERE NOT EXISTS (
      SELECT 1 FROM public.orders AS checkout_order WHERE checkout_order.id = item.order_id
    )
  ) THEN
    RAISE EXCEPTION 'delete_test_orders:orphan_items' USING ERRCODE = 'P0001';
  END IF;
END $$;

COMMIT;
