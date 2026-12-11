-- Synthetic prerequisites for the real checkout/hold and deletion migrations.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE SCHEMA storage;
CREATE TABLE storage.objects(bucket_id text, name text, PRIMARY KEY(bucket_id,name));
CREATE TABLE public.products(id uuid PRIMARY KEY, title text NOT NULL, stock integer, price numeric, sale_price numeric);
CREATE TABLE public.product_images(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products ON DELETE CASCADE, image_url text);
CREATE TABLE public.product_categories(product_id uuid REFERENCES public.products ON DELETE CASCADE);
CREATE TABLE public.terms_versions(version text PRIMARY KEY);
INSERT INTO public.terms_versions VALUES ('fixture');
CREATE TABLE public.orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_name text, customer_phone text, customer_email text,
  customer_address text, customer_note text, fulfillment_method text, payment_method text,
  payment_status text, payment_provider text, payment_provider_order_id text, paid_at timestamptz,
  total_price numeric, status text, user_id uuid, idempotency_key uuid UNIQUE, idempotency_fingerprint text,
  terms_version text, terms_accepted_at timestamptz, currency text, delivery_fee numeric, bog_create_order_attempted boolean
);
CREATE TABLE public.order_items(order_id uuid REFERENCES public.orders, product_id uuid REFERENCES public.products,
  product_title text, product_price numeric, quantity integer);
CREATE TABLE public.order_notification_outbox(order_id uuid, event_type text, channel text, UNIQUE(order_id,event_type,channel));
GRANT USAGE ON SCHEMA storage TO service_role;
GRANT SELECT ON storage.objects TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
