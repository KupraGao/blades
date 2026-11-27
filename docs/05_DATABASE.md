# 🗄️ Database Documentation

## 📖 რა არის ეს ფაილი?

ამ ფაილში ინახება მონაცემთა ბაზასთან დაკავშირებული ინფორმაცია.

მაგალითად:

- Tables
- Relationships
- SQL Scripts
- RLS Policies
- Storage Buckets
- Migrations

ეს დოკუმენტი გამოიყენება მონაცემთა ბაზის სტრუქტურის სამართავად.

---

## Tables

- products
- brands
- categories
- product_images
- product_categories
- orders
- order_items
- admin_users
- profiles
- youtube_latest_videos_cache

---

## Customer Profiles (`profiles`)

Live application table for customer display contact fields. **Executed
manually in the Supabase SQL Editor** for this milestone — the repository
did **not** gain a checked-in migration file for this DDL.

### Schema (live)

- `id` — UUID PK; references `auth.users(id)` `ON DELETE CASCADE`
- `full_name` — text
- `phone` — text
- `created_at` / `updated_at` — timestamptz

### Source-of-truth boundaries

| Concern | Source |
|---------|--------|
| Identity / email / password / session / email confirmation | Supabase Auth (`auth.users`) |
| Customer `full_name` / `phone` (application) | `public.profiles` |
| Order contact fields (`customer_name` / `customer_email` / `customer_phone`) | Historical **order snapshots** — not live profile data |
| Admin operator authorization | `admin_users` only — **not** a customer registry |
| Order ownership | `orders.user_id` → `auth.users(id)` (unchanged) |

### Triggers (live)

- **AFTER INSERT** on `auth.users` — creates a matching `profiles` row from
  `raw_user_meta_data` (`full_name` / `phone`) for new signups
- **BEFORE UPDATE** on `profiles` — maintains `updated_at`

### Backfill

Existing Auth users were backfilled into `profiles` from
`auth.users.raw_user_meta_data` when the table was introduced.

### Privileges / RLS (live)

- RLS **enabled**
- Authenticated customer: **SELECT** own row (`id = auth.uid()`)
- Authenticated customer: **UPDATE** own row
- Authenticated customer: **no** INSERT / **no** DELETE
- Admin privileged reads/joins use existing service-role server architecture
  (`createAdminClient()` after `requireAdmin()` / `getAuthorizedAdmin()`)

### Application usage

- Customer Account reads name/phone primarily from `profiles`; falls back to
  Auth `user_metadata` only if the profile row is missing
- Customer profile updates use the normal authenticated Supabase SSR client
  and RLS (no service role; do not write Auth `user_metadata`)
- Admin Users list/detail joins `profiles` for name/phone (email and
  registration / confirmation remain from Auth)

---

## Admin Authorization (`admin_users`)

Live-verified application authorization table for Admin operators.

- `user_id` — UUID PK; references `auth.users(id)` `ON DELETE CASCADE`
- `display_name` — app-controlled Admin display name (NOT NULL; non-blank)
- `is_active` — when `false`, Admin authorization is denied
- `created_at` / `updated_at`

**Authorized Admin** = authenticated Auth UUID has an `admin_users` row with
`is_active = true`.

Authorization is **UUID-based**. Email is never the authorization key.
Email continues to come from the authenticated Supabase Auth user.

### Privileges / RLS (live verified)

- RLS **enabled**
- No user-facing RLS policies
- `anon` / `authenticated`: **no** table privileges
- Server authorization lookup uses privileged `createAdminClient()`
  after `getAuthUser()` verifies identity

### Application helpers

- `getAuthUser()` — authentication identity only
- `getAuthorizedAdmin()` — Auth UUID + active `admin_users` row

### Phase boundaries

- S2B: Admin authorization lookup + login-time gate + display name
- S3: `/admin/(protected)/**` route/UI protection via `getAuthorizedAdmin()`
  (`/admin/login` public; active Admin → `/admin`)
- S4: `requireAdmin()` on privileged Server Actions / Admin reads
- S5: Catalog Security Hardening ✅ (GRANT/RLS/Storage + privileged Admin
  Catalog write path) — see Catalog privileges / RLS / Storage below
- **S6 Customer Ownership — COMPLETE**
  - S6A: `orders.user_id` nullable FK; Guest may remain `NULL`; no email
    backfill of historical Guest orders
  - S6B: Customer Auth / Account (separate from Admin `admin_users`)
  - S6C: guest success HMAC proof + claim (`user_id IS NULL` only)
  - S6D: My Orders queries filter by auth `user.id`
  - S6E: authenticated `createOrder` sets `user_id` from `getAuthUser()` only
- **Customer Profiles + Admin Users (read-only) — COMPLETE for current scope**
  - `public.profiles` live (manual SQL Editor; no in-repo migration)
  - Customer Account edit of own name/phone; password forgot/reset/change
  - `/admin/users` + `/admin/users/[id]` read-only (Auth + profiles join;
    owned orders via `orders.user_id` only)
  - Deferred (intentional): customer email change; Admin edit/delete/ban/
    invite; Admin password / role management
- Adjacent remaining: guest `createOrder` abuse controls; S7 Payments
  (**partial:** S7A DB ✅ + S7B-1 ✅ + S7B payment-method ✅; real provider /
  webhooks / refunds remaining); Order Confirmation email (not implemented)

Storefront supports **Guest** and **Customer** checkout. Admin remains a
separate authorization path (`admin_users`). `admin_users` is **not** a
customer registry.

---

## Orders (application-level fields evidenced by code)

Fields written/read by the application:

- `id` — UUID primary key; returned after insert; Admin / checkout routes;
  `order_items.order_id`; `cancel_order` RPC argument
- `order_number` — customer-facing `BIGINT UNIQUE NOT NULL`
  (live DB verified; generated by `public.orders_order_number_seq`)
- `customer_name`
- `customer_phone`
- `customer_email` — nullable in mapper (`null` when omitted)
- `customer_address` — nullable; required for Delivery, forced `NULL` for Pickup
- `fulfillment_method` — `delivery` | `pickup` (`NOT NULL`, no permanent DB default)
- `customer_note` — nullable in mapper (`null` when omitted)
- `total_price` — calculated server-side from resolved items (`price * quantity`)
- `status` — see supported statuses below
- `created_at` — read by Admin Orders list / detail
- `user_id` — UUID NULL; FK → `auth.users(id)` `ON DELETE SET NULL`
  (live DB verified; index `orders_user_id_not_null_idx`)
  - `NULL` = Guest Order; non-null = owned by that Auth user
  - Ownership is **server-controlled only** — not accepted from the browser
  - Guest `createOrder` → `user_id = null`; authenticated → `getAuthUser().id`
  - Existing pre-S6A / unclaimed Guest rows remain `user_id` NULL
    (never backfilled by email)
- Payment columns (S7A — live DB verified; **written by Checkout as of S7B**):
  - `payment_method` — TEXT NULL; allowed non-null: `online` | `pay_at_pickup`
    (**no** `cash_on_delivery`)
  - `payment_status` — TEXT NOT NULL DEFAULT `unpaid`; allowed: `unpaid` |
    `pending` | `paid` | `failed` | `refund_pending` | `refunded`
  - `payment_provider` / `payment_transaction_id` — TEXT NULL
  - `payment_provider_order_id` — TEXT NULL (S7C-5; **LIVE / executed**).
    Provider payment/order-request id (later BOG `order_id`). Distinct
    from `payment_transaction_id`. Create path does not write it yet.
  - `paid_at` — TIMESTAMPTZ NULL
  - New Checkout orders (S7B): set `payment_method` from validated input;
    server sets `payment_status = unpaid` (online ≠ charged)
  - Historical pre-S7B rows may remain: method NULL, status unpaid, metadata NULL
  - Order `status` and `payment_status` are independent lifecycles
  - S7B required **no** new schema migration (S7A columns sufficient)

### Fulfillment method (live DB verified)

- Column: `orders.fulfillment_method` — `TEXT NOT NULL`
- Allowed values: `delivery` | `pickup`
- No permanent database default (application UI defaults Checkout to `delivery`)
- Delivery persists a trimmed `customer_address`
- Pickup persists `customer_address = NULL` (server mapper always nulls Pickup address,
  including stale client address after Delivery → Pickup switch)
- **S7B-1 Delivery minimum (app):** Delivery allowed only when selected /
  authoritative subtotal ≥ 150 GEL; under threshold Checkout disables delivery,
  keeps pickup, shows localized message, switches delivery → pickup. Server
  rejects delivery under 150 using resolved DB prices **before** inserts /
  stock decrement. Delivery in Tbilisi is free (no delivery fee column / charge).
- Admin may change Delivery ↔ Pickup only while status is
  `pending` / `confirmed` / `processing` (status and stock unchanged)

### Order Number (live DB verified)

- Column: `orders.order_number` — `BIGINT`, `NOT NULL`, `UNIQUE`
- Sequence: `public.orders_order_number_seq`
- Existing rows backfilled chronologically (`10001`, `10002`, `10003`, …)
- New inserts receive the next sequence value automatically
- Database stores the numeric value (`10004`)
- Presentation displays `#10004` (`#` is UI-only)

UUID `id` remains the internal technical identifier and is **not** replaced
by `order_number` for FKs, Admin detail URLs, checkout success URLs,
or cancellation RPC.

Other exact PostgreSQL column types, defaults, indexes, and constraints for
the broader catalog remain implementation-dependent / live DB unless noted
above.

### Supported order statuses (current)

Live `orders_status_check` allows exactly:

- `pending` — set on create
- `confirmed`
- `processing`
- `shipped` — Delivery fulfillment path
- `ready_for_pickup` — Pickup fulfillment path
- `delivery_failed` — Delivery exceptional path (attempt failed; goods not assumed returned)
- `returned_to_store` — Delivery terminal path after physical return + inventory restore
- `completed` — terminal (successful fulfillment)
- `cancelled` — terminal (cancellation workflow)

Presentation (Admin / storefront) maps these codes to KA/EN labels.
The database values themselves are **not** translated.

`cancelled` and `returned_to_store` are **different** terminal outcomes and must not
be treated as synonyms.

### Fulfillment-aware workflows (current)

**Delivery (normal):**

`pending → confirmed → processing → shipped → completed`

Backward corrections (status-only, no stock change):

`confirmed → pending`, `processing → confirmed`

No normal `shipped → processing`.

**Delivery (exceptional):**

`shipped → delivery_failed → shipped` (Retry Delivery)

Stock does **not** change on either exceptional hop.

**Delivery (physical return):**

`delivery_failed → returned_to_store`

This is **not** an ordinary `updateOrderStatus` transition.
It uses PostgreSQL `return_delivery_to_store` (status + stock restore).

**Pickup:**

`pending → confirmed → processing → ready_for_pickup → completed`

Backward corrections:

`confirmed → pending`, `processing → confirmed`, `ready_for_pickup → processing`

Pickup must never enter `delivery_failed` or `returned_to_store`.

### Cancellation rules (current)

Allowed from: `pending` / `confirmed` / `processing`

Also allowed for Pickup: `ready_for_pickup`

Not allowed from: `shipped` / `delivery_failed` / `returned_to_store` /
`completed` / `cancelled`

`cancelled` is terminal via `cancel_order` only.

### Historical record behavior

`completed`, `cancelled`, and `returned_to_store` orders are historical business records.

They remain stored and visible in Admin.

Hard delete for orders is **not** part of the current architecture.

---

## Order Items (application-level fields evidenced by code)

Fields written/read by the application:

- `id` — selected in Admin / get-order queries
- `order_id`
- `product_id`
- `product_title` — snapshot from authoritative DB product title at order time
- `product_price` — snapshot from authoritative DB product price at order time
- `quantity`

No image snapshot column on `order_items`.
Admin Order Items do not currently display product thumbnails.

---

## Storage

Bucket: `product-images`

- `public = true` — intentional public **READ** for storefront image URLs
- Anonymous / authenticated **upload/write** policies removed (S5)
- Public **SELECT** remains
- Admin uploads use privileged server client after `requireAdmin()`

Bucket: `promo-banners` — **live / executed** (`docs/sql/create-promo-banners.sql`)

- `public = true` for storefront poster URLs
- Anonymous / authenticated **upload/write** policies must **not** be added
- Admin uploads use privileged server client after `requireAdmin()`
- Object keys: `{uuid}-promo-banner.webp` stored in
  `promo_banners.image_path` (not a full public URL)

---

## Relationships

products

↓

product_images

↓

product_categories

↓

categories

↓

brands

orders

↓

order_items (`order_id` → `orders.id`)

order_items

↓

products (`product_id` → `products.id`)

auth.users

↓

profiles (`id` → `auth.users.id` `ON DELETE CASCADE`)

auth.users

↓

admin_users (`user_id` → `auth.users.id` `ON DELETE CASCADE`)

auth.users

↓

orders.user_id (`NULL` = Guest; non-null → `auth.users.id` `ON DELETE SET NULL`)

Foreign-key constraint definitions for Catalog / Orders are assumed by
application usage but are **not** always confirmed by repository SQL
migrations. `profiles` FK / triggers / RLS were applied live via the
Supabase SQL Editor (no in-repo migration file for that work).

---

## Product sale price (`products.sale_price`)

**Live / executed.** Column exists in the production database. Applied
manually in the Supabase SQL Editor from
`docs/sql/add-products-sale-price.sql` (kept as migration history). The
app does **not** auto-run SQL. This migration is **not** pending.

No backfill was performed; products without a discount remain
`sale_price = NULL`. No `is_on_sale` / `is_discounted` /
`discount_percent` column.

| Column | Type | Nullable | Meaning |
|--------|------|----------|---------|
| `products.price` | numeric (existing catalog column) | existing | Regular / original catalog price |
| `products.sale_price` | `numeric` | yes | Optional discounted selling price; `NULL` = not on sale |

Constraint `products_sale_price_valid` (**active**):

```sql
sale_price IS NULL
OR (sale_price > 0 AND sale_price < price)
```

Effective selling price (application + checkout):

- valid `sale_price` present → charge `sale_price`
- otherwise → charge `price`

Discount percentage is **derived** application-side, not stored:
`round(((price - sale_price) / price) * 100)`.

### Catalog query column `products.effective_price` (**live / executed**)

Read-only generated column for filter/sort/pagination:

```sql
effective_price numeric GENERATED ALWAYS AS (COALESCE(sale_price, price)) STORED
```

SQL: `docs/sql/add-products-effective-price.sql` — **executed** in the
Supabase SQL Editor (`Success. No rows returned`). The app does **not**
auto-run SQL. Index `products_effective_price_idx` is **live**.

Storefront Min/Max now filters on `effective_price` (verified: product
price 320 / sale_price 280 is visible at Min 250–Max 300 and hidden at
Min 300–Max 350). Admin `price-asc` / `price-desc` also use this column.
Storefront has **no** customer-facing price-sort UI.

Not Admin-editable. Not in Product create/update payloads. Does **not**
replace `price` / `sale_price`. Does **not** affect
`order_items.product_price` or checkout `resolveOrderItems`.

There is **no** promotional banner / promo-poster table.

An existing catalog category named Discount, if present, is leftover
category data only — **not** the technical source of truth for pricing
and was **not** physically deleted. Storefront "ფასდაკლება / Sale" is a
virtual filter (`?category=sale` → `sale_price IS NOT NULL`). Admin
product assignment hides that category by name (`ფასდაკლება` /
Discount/Sale). No category slug exists. Optional future cleanup of the
unused row is out of scope.

`order_items.product_price` remains the **unit price charged at order
creation** (historical snapshot). Later sale changes do not rewrite
past orders.

Homepage Sale Slider #2 reads `sale_price IS NOT NULL` (limit 10,
newest first; no stock predicate in the query).

---

## Order Behavior (code-backed)

- Browser does **not** provide authoritative price / title / total
- `createOrder` resolves products from `products` (`id`, `title`, `price`,
  `sale_price`, `stock`) and charges the **effective** unit price
  (`sale_price` when valid/present, else `price`)
- Duplicate `productId` lines are consolidated before stock validation
- Stock is validated before order creation
- Delivery (S7B-1): after resolve, authoritative **effective selling**
  subtotal must be ≥ 150 GEL when `fulfillment_method` is delivery;
  otherwise reject before inserts / stock decrement (do not trust client
  totals). Threshold itself is unchanged (150 GEL, no delivery fee)
- Payment (S7B): new orders accept only `online` with delivery or pickup.
  `validateOrder` and the checkout record helper reject a new
  `pay_at_pickup` order before the RPC. A matching historical
  `pay_at_pickup` attempt is read back and does not create an order or
  change stock. The CHECK still allows `online` | `pay_at_pickup` so old
  rows stay valid. Unknown methods (incl. COD strings) are still rejected.
  `docs/sql/add-checkout-contract-snapshot.sql` adds nullable
  `terms_version`, `terms_accepted_at`, `currency`, `delivery_fee`,
  `contract_confirmed_at` and `contract_confirmed_by`. It does not backfill
  old orders. It is not applied to Production. The replaced RPC keeps the
  10-argument signature, returns a matching idempotency row before the new
  checks, then rejects a new `pay_at_pickup` insert, requires an email, and
  compares confirmed prices with locked prices before the stock decrement.
  `terms_versions.body_ka` and `body_en` store the full `2026-11-27` text.
  The immutability trigger rejects later changes. A contract email reads
  that stored text and does not copy the live site text. An order with a
  null `terms_version` has no invented terms.
  `docs/sql/add-order-notification-outbox.sql` runs first. It adds
  `order_notification_outbox`, unique on `(order_id, event_type, channel)`,
  with RLS and no anon or authenticated access, and an after-insert/update
  trigger that writes the notification intent in the same transaction. It
  is not applied to Production and does not backfill old orders. `channel`
  is `email` or `sms`; only email is written now. Status `exhausted` keeps
  the row after eight failures. A new order that has `terms_version` and
  no `contract_confirmed_at` cannot start fulfillment. A row without
  `terms_version` stays on the existing paid fulfillment rule.
- `total_price` is computed only from resolved **effective** item prices × quantities
- Order line title/price are snapshotted onto `order_items`
  (`product_price` = charged unit at that moment)
- After successful `orders` + `order_items` insert, product `stock` is decremented
- Partial-failure compensation deletes / stock restore are best-effort
  (not a full DB transaction / RPC for **order creation**)
- Checkout persists `payment_method`; server sets `payment_status = unpaid`
  (S7B). Provider / webhooks / auto-`paid` / refunds not implemented.
  S7C-5 `payment_provider_order_id` is **LIVE** (TEXT NULL); create path
  does not write it yet.

### Stock semantics (current)

| Event | Stock effect |
|-------|----------------|
| Order creation | Decrement after successful `orders` + `order_items` insert |
| Normal forward / backward status changes | No change |
| `shipped → delivery_failed` | No change |
| `delivery_failed → shipped` (retry) | No change |
| `cancel_order` (valid cancel statuses) | Additive restore (RPC) |
| `return_delivery_to_store` (`delivery_failed` → `returned_to_store`) | Additive restore (RPC) |

### Cancellation + stock restore (RPC-backed)

- App cancel path: privileged Server Action → `rpc("cancel_order")` only
- Database function: `public.cancel_order(p_order_id uuid)`
- Runs in a PostgreSQL transaction with order row locking (`FOR UPDATE`)
- Sets order `status` → `cancelled`
- Restores ordered quantities **additively** to product `stock`
- Designed for exactly-once / idempotent cancellation
  (concurrent double-cancel protected; already-cancelled is idempotent)
- Application TypeScript does **not** perform stock restoration on cancel
- Verified function fingerprint (MD5 of `pg_get_functiondef`):
  `69efa557c03975d0acce40378ff7ce02`

### Return to Store + stock restore (RPC-backed)

- App path: privileged Server Action → `rpc("return_delivery_to_store")` only
- Database function: `public.return_delivery_to_store(p_order_id uuid)`
- Requires Delivery fulfillment and current status `delivery_failed`
- Locks order (`FOR UPDATE`), sets `status` → `returned_to_store`,
  restores ordered quantities **additively** from `order_items`
- Status change + inventory restore occur in **one** PostgreSQL transaction
- Exactly-once / idempotent:
  already `returned_to_store` returns success with `already_returned = true`
  and does **not** restore stock again
  (manually verified: first call restored stock; second call returned
  `already_returned = true` with unchanged stock)
- Application TypeScript does **not** perform stock restoration for Return to Store
- This path is **not** ordinary cancellation and must not be merged with `cancelled`
- Verified function fingerprint (MD5 of `pg_get_functiondef`):
  `522f9bffa5a2cfa34ddb5f54901fa6e2`

Exact RPC SQL is managed in the live Supabase database and is
**not checked into this repository** as a migration file.

---

## RLS / Access Architecture

- Public/anon broad Orders access is **not** intentionally opened
- Sensitive server order writes and Admin Orders reads use the
  server-only privileged Supabase client (`src/lib/supabase/admin.ts`)
- Privileged env var names (never commit real values):
  - `SUPABASE_SECRET_KEY` (preferred)
  - `SUPABASE_SERVICE_ROLE_KEY` (fallback)
  - `ORDER_ACCESS_SECRET` (server-only HMAC for guest checkout success
    proof cookies; **not** the Supabase service-role key; never
    `NEXT_PUBLIC_*`)
  - `BOG_CLIENT_ID` / `BOG_CLIENT_SECRET` (server-only Bank of Georgia
    OAuth; never `NEXT_PUBLIC_*`; unused by Checkout until a later
    wiring step)
  - `BOG_CALLBACK_URL` (server-only absolute `https` callback address
    read by `getBogCallbackUrl()`; not `NEXT_PUBLIC_*`; not taken from
    the request Origin). This document does not confirm that the
    variable is set in any environment
  - Also required for storefront Auth / SSR: `NEXT_PUBLIC_SUPABASE_URL`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- **Production (Vercel):** these names must match the same Supabase project
  as the working local environment (values not documented). Verified after
  alignment: Production checkout, success PII, and success thumbnails.
- Normal storefront product reads continue via the anon server client
  (`src/lib/supabase/server.ts`)

### S7A Payments foundation (live DB verified)

- Additive `orders` payment columns **executed and verified** in Production
- `payment_method` TEXT NULL — CHECK allows `online` | `pay_at_pickup` only
  when non-null (**no** `cash_on_delivery`)
- `payment_status` TEXT NOT NULL DEFAULT `unpaid` — CHECK:
  `unpaid` | `pending` | `paid` | `failed` | `refund_pending` | `refunded`
- `payment_provider` TEXT NULL; `payment_transaction_id` TEXT NULL;
  `paid_at` TIMESTAMPTZ NULL
- `payment_provider_order_id` TEXT NULL — S7C-5 **LIVE / executed** in
  Supabase (`docs/sql/add-orders-payment-provider-order-id.sql` history;
  app never auto-applies). Provider-neutral payment/order-request
  identifier (later BOG `order_id`). Existing rows stay NULL. No index /
  extra CHECK. `payment_transaction_id` remains the final provider
  transaction id.
- Historical orders verified: `payment_method` NULL, `payment_status` unpaid,
  provider / transaction / `paid_at` NULL
- Order status and payment status remain independent
- **S7B app usage:** Checkout writes `payment_method`; create path forces
  `payment_status = unpaid`. No S7B DDL / migration.
- **Not** yet: Checkout does not call BOG. The app still does not write
  `payment_provider_order_id`. Commit `00c1bf0` added
  `src/lib/orders/prepare-bog-create-order.ts`, which can read a saved
  `online` order and build a Create Order body; `createOnlineBogOrder`
  can call Create Order, but nothing in Checkout imports it. The callback
  route still returns HTTP **503**. No live bank operation is confirmed
  here. Refunds are not implemented. There is no in-repo migration for
  the original S7A DDL

### Guest success order access (S6C Step 1)

- UUID alone does **not** grant guest success / order PII access
- After successful `createOrder`, server issues a short-lived httpOnly
  signed cookie bound to that `orderId` (`src/lib/orders/order-access-proof.ts`)
- Checkout success uses `getCheckoutSuccessOrder` (signed-in owner, or
  proof only for an unclaimed order)
- Checkout payment status uses `readCheckoutPaymentStatus` with the same
  ownership check
- After claim, the old guest proof does not authorize success or payment
  status reads
- Admin order detail uses `getAdminOrder` (`requireAdmin()` then privileged read)

### Guest → Customer claim (S6C Step 2 — app)

- `claimGuestOrder(orderId)`: `getAuthUser()` + valid order-access proof
- Ownership attach: conditional `UPDATE` only when `user_id IS NULL`
- Email alone does **not** authorize claim
- Client must not supply `user_id`
- **Manually verified:** Guest `#10029` claim succeeded; second account denied;
  UUID-only/incognito exposed no PII; Admin access intact

### Customer My Orders (S6D — app)

- `getCustomerOrders` / `getCustomerOrder`: `getAuthUser()` then
  `createAdminClient()` with `user_id = auth user.id` in the query
- Detail requires both `id` and `user_id` filters (no load-then-check)
- Optional live `products` / image join is for display only; ownership
  filter is applied on `orders` before mapping
- Email alone does **not** authorize; client must not supply `user_id`
- Historical title/price/qty from `order_items`; missing product still shown

### Logged-in checkout auto-ownership (S6E — app)

- `createOrder` sets `orders.user_id` from `getAuthUser()` only
- Authenticated → auth `user.id`; Guest → `NULL`
- Never from `CreateOrderInput` / client / FormData / URL
- Guest success proof still issued; claim path unchanged for Guest orders

### Customer Profiles access (app — live DB; no in-repo migration)

- Customer self-service updates: authenticated SSR client + RLS on own
  `profiles` row only (no service role)
- Admin Users: `requireAdmin()` → `createAdminClient()` → Auth Admin APIs
  + `profiles` join; only safe DTOs to UI (no passwords / tokens)
- Admin customer Order History: `orders.user_id =` selected Auth user id
  only — never email matching; guest orders with the same
  `customer_email` are **not** owned orders

### Catalog privileges (S5 — live verified)

Tables: `products`, `brands`, `categories`, `product_categories`,
`product_images`

| Role | SELECT | INSERT / UPDATE / DELETE |
|------|--------|--------------------------|
| `anon` | allow | **deny** |
| `authenticated` | allow | **deny** |
| `service_role` | allow | **allow** (Admin CMS path) |

Admin Catalog CMS write path:

```text
requireAdmin() → createAdminClient() → service_role → Catalog CRUD
```

### Storefront Home catalog reads (app — no schema change)

- Featured Catalog Filters use existing columns/relations only:
  - Category: `product_categories.category_id` (stable ID; display via
    `categories.name_ka` / `name_en`)
  - Virtual sale filter: URL `category=sale` → `products.sale_price IS NOT NULL`
    (not the obsolete Discount category membership). The Discount DB row
    still exists; storefront replaces it in the filter list.
  - Price: `products.effective_price` (GEL; generated
    `COALESCE(sale_price, price)`). **Live.** Optional min/max via query
    `gte` / `lte`. SQL: `docs/sql/add-products-effective-price.sql` —
    **executed** (history). Index `products_effective_price_idx` is live.
    Admin still edits only `price` / `sale_price`. Display/checkout still
    use helpers on `price` + `sale_price`. Storefront has no price-sort UI.
- Exact filtered count + `.range` pagination (20/page) on the anon server
  client
- Latest Products is a separate unfiltered `getProducts` read (`limit: 10`)

### Storefront Brands reads (app — no schema change)

Existing `brands` fields used by the storefront (application-level; not a
new migration):

- `id`
- `name` — single display name field (not localized Brand names)
- `slug` — pathname identity for `/brands/[slug]`
- `logo` — nullable URL string (optional; first-letter fallback when null)

**Slug safety (application):** lookup is exact-slug; **exactly one** row
required. Zero matches → not found. Multiple matches → fail closed / not
found. Do **not** assume a repository-proven `brands.slug UNIQUE`
constraint (not documented from checked-in migrations).

`products.brand_id` → Brand relation for Brand-scoped catalog reads.

Directory (`/brands`):

- Public catalog read of `brands` with nested `products(count)` for
  `productCount` (no N+1 per Brand; **no** new RPC)

Brand PLP (`/brands/[slug]`):

- Resolve Brand by slug, then `getProducts` with fixed `brand_id` plus
  optional category / minPrice / maxPrice; exact filtered count + `.range`
  (20/page) on the existing anon server client
- **No** new table, column, migration, RPC, or RLS policy for Storefront
  Brands

### Catalog RLS (S5 — live verified)

RLS **ON** for:

- `products`
- `brands`
- `categories`
- `product_categories`
- `product_images`

Dangerous public WRITE policies removed, including:

- `brands` public INSERT / UPDATE / DELETE
- `product_images` public DELETE

### Promo banners (`public.promo_banners`) — **live / executed**

Applied manually in the Supabase SQL Editor from
`docs/sql/create-promo-banners.sql` (kept as migration history). The app
does **not** auto-run SQL.

| Column | Type | Notes |
|--------|------|--------|
| `id` | uuid PK | `gen_random_uuid()` |
| `image_path` | text NOT NULL | Storage key in bucket `promo-banners` |
| `title_ka` / `title_en` | text NULL | Optional overlay; all four may be empty |
| `subtitle_ka` / `subtitle_en` | text NULL | Optional overlay |
| `link_url` | text NULL | Internal path only (`/`…, not `//`); NULL = not clickable |
| `is_active` | boolean NOT NULL default true | Storefront visibility |
| `sort_order` | integer NOT NULL default 0 | **Internal** Admin order (`1..N`). Not an editable form field. Create appends; edit preserves; delete reindexes remaining rows. Includes inactive rows |
| `created_at` / `updated_at` | timestamptz | `updated_at` via BEFORE UPDATE trigger |

Privileges (live):

| Role | SELECT | INSERT / UPDATE / DELETE |
|------|--------|--------------------------|
| `anon` / `authenticated` | active rows only (`is_active = true`) | **deny** |
| `service_role` | all rows | **allow** (Admin CMS after `requireAdmin()`) |

Storefront query also filters `is_active = true` and orders
`sort_order ASC, created_at ASC`. Inactive rows remain Admin-editable
via `createAdminClient()`.

No `product_id`, scheduling, analytics, or CTA-label columns.

### YouTube latest-videos cache (`public.youtube_latest_videos_cache`) — **live / executed**

Applied manually in the Supabase SQL Editor. History:
`docs/sql/create-youtube-latest-videos-cache.sql`. The app does **not**
auto-run SQL. The live table already exists — do not re-execute this
DDL against production unless documenting a new environment.

**Purpose:** resilient storefront snapshot of the **last successful**
Home YouTube Atom/RSS parse (1–3 videos). RSS remains the primary
source. This is **not** CMS content, **not** customer data, and **not**
order data.

| Column | Type | Notes |
|--------|------|--------|
| `id` | text PK | Singleton. Application uses `bladesge` |
| `videos` | jsonb NOT NULL | Array of `{ videoId, title, published, url, thumbnail }` |
| `fetched_at` | timestamptz NOT NULL | Time of the successful RSS snapshot |
| `updated_at` | timestamptz NOT NULL default `now()` | Last upsert |

Constraints (live): `jsonb_typeof(videos) = 'array'`;
`jsonb_array_length(videos) BETWEEN 1 AND 3`.

Privileges (live):

| Role | Access |
|------|--------|
| `anon` / `authenticated` | **REVOKE ALL** (no SELECT / INSERT / UPDATE / DELETE) |
| Privileged server (`createAdminClient()`) | read + upsert (RLS bypass via service role) |

RLS is **enabled**. No user-facing policies. Browser/client must never
write this table. Snapshot rows are database state, not source-code
configuration — do not hardcode video IDs in the app.

Application: `src/lib/youtube/latest-videos-cache.ts` +
`fetchLatestYoutubeVideos()`.

### Orders / Checkout (not closed by S5)

Orders / Checkout security review remains a **separate next step**.
Exact Orders RLS policy SQL is not stored in this repository.

---

## SQL Scripts

აქ შეინახება ყველა Migration და SQL Script.

`docs/sql/add-orders-payment-provider-order-id.sql` — **executed**
(history). Adds nullable `orders.payment_provider_order_id text`
(provider payment/order-request id, e.g. later BOG `order_id`). Distinct
from `payment_transaction_id`. The app never auto-applies it.

`public.profiles` foundation DDL was applied manually in the Supabase SQL
Editor. There is **no** in-repo migration file for profiles as part of that
work — document the live DB state above; do not claim a repo migration
exists.

`docs/sql/add-products-sale-price.sql` — **executed** (history). Adds
nullable `products.sale_price numeric` + CHECK `products_sale_price_valid`.
The app never auto-applies it.

`docs/sql/add-products-effective-price.sql` — **executed** (history). Adds
generated `products.effective_price` (`COALESCE(sale_price, price)`) +
index `products_effective_price_idx`. The app never auto-applies it.

`docs/sql/create-promo-banners.sql` — **executed** (history). Creates
`public.promo_banners`, active-only public SELECT RLS, `updated_at`
trigger, and public-read storage bucket `promo-banners`. The app never
auto-applies it.

`docs/sql/create-youtube-latest-videos-cache.sql` — **executed**
(history). Creates `public.youtube_latest_videos_cache` (singleton
`bladesge`, jsonb 1–3 videos, RLS on, `anon`/`authenticated` revoked).
Persistent fallback for Home YouTube RSS — not CMS. The app never
auto-applies it. The live table already existed when this history file
was added.
