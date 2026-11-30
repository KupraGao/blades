# Checkout freeze / unfreeze (Production) — prepared only, not executed

Works on **both** current Production (`create_checkout_order`) and post-Lifecycle
(`begin_online_checkout`). Keeps Checkout stopped during rollback so the old
app cannot create unpaid orders again.

## Freeze (before backup/SQL/deploy, and keep during app rollback)

```sql
-- Production blades only. Operator-approved.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.create_checkout_order FROM service_role;
-- After lifecycle migration also:
-- REVOKE EXECUTE ON FUNCTION public.begin_online_checkout FROM service_role;
-- REVOKE EXECUTE ON FUNCTION public.ensure_checkout_selection_hold FROM service_role;
COMMIT;
```

Verify freeze: Checkout submit returns RPC permission / unavailable; no new `orders` row.

## Unfreeze (only after Lifecycle app is live and smoke-passed)

```sql
BEGIN;
GRANT EXECUTE ON FUNCTION public.begin_online_checkout TO service_role;
GRANT EXECUTE ON FUNCTION public.ensure_checkout_selection_hold TO service_role;
-- Keep create_checkout_order revoked for new online flow, OR grant only if
-- historical replay tooling still requires it under controlled ops.
COMMIT;
```

## Rollback rule

If app is rolled back to `b00dbb3`, **do not unfreeze** `create_checkout_order`
until a fixed build is ready. Leaving Checkout frozen is preferred over
re-enabling unpaid-order creation on failed payments.
