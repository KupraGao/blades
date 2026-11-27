-- Order notification outbox. Manual SQL Editor execution only.
-- Not applied to Production. The isolated checkout test project needs its
-- own approved run. The app does not apply this file. No historical orders
-- are backfilled.
--
-- Run this file before docs/sql/add-checkout-contract-snapshot.sql.
-- The reverse order also applies: this file does not require the new order
-- columns, and the snapshot file does not require this table. The trigger
-- reads contract_confirmed_at only through to_jsonb(NEW), so the function
-- can be created before that column exists.
--
-- The trigger inserts the intent in the same transaction as the order
-- insert, the transition to paid, or the first contract acceptance.
-- A repeated callback does not change those facts, so it does not insert
-- another row. Rendering and Resend happen later. A sent row is not sent
-- again. After eight failed attempts the row stays exhausted.

BEGIN;

CREATE TABLE IF NOT EXISTS public.order_notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  provider_key uuid NOT NULL DEFAULT gen_random_uuid(),
  recipient text,
  subject text,
  body_text text,
  body_html text,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  CONSTRAINT order_notification_outbox_status_check
    CHECK (status IN ('pending', 'sent', 'failed', 'exhausted')),
  CONSTRAINT order_notification_outbox_channel_check
    CHECK (channel IN ('email', 'sms')),
  CONSTRAINT order_notification_outbox_event_check
    CHECK (event_type IN (
      'order_received',
      'payment_confirmed',
      'admin_paid_order_notification',
      'contract_confirmed'
    )),
  CONSTRAINT order_notification_outbox_identity_uidx
    UNIQUE (order_id, event_type, channel)
);

CREATE INDEX IF NOT EXISTS order_notification_outbox_due_idx
  ON public.order_notification_outbox (created_at)
  WHERE channel = 'email' AND status IN ('pending', 'failed');

ALTER TABLE public.order_notification_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_notification_outbox FROM PUBLIC;
REVOKE ALL ON TABLE public.order_notification_outbox FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.order_notification_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_order_notification_intents()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  current_row jsonb := to_jsonb(NEW);
  previous_row jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.order_notification_outbox (order_id, event_type, channel)
    VALUES (NEW.id, 'order_received', 'email')
    ON CONFLICT (order_id, event_type, channel) DO NOTHING;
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
$$;

DROP TRIGGER IF EXISTS orders_enqueue_notification_intents ON public.orders;
CREATE TRIGGER orders_enqueue_notification_intents
  AFTER INSERT OR UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_order_notification_intents();

COMMENT ON TABLE public.order_notification_outbox IS
  'Durable email outbox. The intent row is committed with the order change. SMS may use channel sms later. service_role only.';

COMMIT;
