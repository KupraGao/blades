# Blades Premium Starter

Next.js + Tailwind + Supabase ecommerce application.

## Run

```bash
npm install
npm run dev
```

Open: http://localhost:3000

## Contact form

To send messages directly from the site, configure the server with a Resend
`RESEND_API_KEY` that has sending permission and a `CONTACT_FROM_EMAIL` sender
on a domain verified in Resend. With either setting absent, the contact form
opens a prefilled draft in the visitor's email app for them to review and send.

## Structure (high level)

- `src/app/(shop)` — storefront routes (home, products, cart, checkout, wishlist)
- `src/app/admin` — Admin CMS (products, brands, categories, orders)
- `src/components` — UI by domain (cart, checkout, product, admin, layout, …)
- `src/actions` — Server Actions (products, brands, categories, orders)
- `src/lib` — business/helpers (products, orders, supabase clients)
- `src/context` — Cart / Wishlist / Language contexts

## Current status (high level)

- Product catalog CRUD and storefront shopping (cart / wishlist) are in place.
- Checkout creates real orders via a server-only privileged Supabase client.
- Order confirmation page clears the cart and shows order details by `orderId`
  (UUID route; customer-facing `#order_number` is displayed).
- Admin Orders Management is complete: list, detail page, controlled status
  workflow, transactional `cancel_order` RPC (stock restore in PostgreSQL),
  and Admin KA/EN localization via the shared LanguageContext.
- Admin Orders List Management is complete: server-side search / filters /
  sort / pagination, URL-driven toolbar, and results counter.
- Customer-facing Order Number (`orders.order_number`) is live in Admin and
  confirmation UI; UUID remains the technical identifier for routes/FKs/RPC.
- Admin Order Details layout ends with Order Management (`OrderStatusActions`).
- **Next milestone:** Delivery / Pickup fulfillment (not implemented yet).

## Notes

- Product catalog and orders are backed by Supabase (not demo/mock data).
- Do not put secret/service-role keys in `NEXT_PUBLIC_*` variables.
- Guest checkout success requires server-only `ORDER_ACCESS_SECRET`
  (HMAC proof cookies; not the Supabase service-role key).
- Online checkout uses server-only `BOG_CLIENT_ID` and `BOG_CLIENT_SECRET`.
  Set `BOG_ENVIRONMENT` and `BOG_CREDENTIAL_ENVIRONMENT` to the environment
  that issued the credentials (`sandbox` or `production`). `BOG_CALLBACK_URL`
  must point to the public HTTPS `/api/payments/bog/callback` route for that
  environment. To exercise checkout with the bank, use sandbox credentials
  and a separate test database. The bank hosts the payment page, and the site
  verifies the bank's payment details before marking an order paid.
- Admin routes use Auth + `admin_users` authorization (not open).
- The app is not claimed as fully production-ready (payments, claim/My Orders,
  SEO, etc. remain future work). See `docs/02_ROADMAP.md` and
  `docs/03_PROJECT_TODO.md`.
