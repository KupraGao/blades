import type { SupabaseClient } from "@supabase/supabase-js";

import { authorizeCheckoutIdentityAccess } from "@/lib/orders/checkout-access-proof";
import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";

const UUID_TEXT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CheckoutOwnHoldCredit = {
  authorized: boolean;
  checkoutId: string | null;
  attemptId: string | null;
  heldByProduct: Map<string, number>;
  phase:
    | "absent"
    | "held"
    | "bank_active"
    | "completed"
    | "unauthorized";
  expiresAt: string | null;
};

/**
 * Reads own held quantities for quote/inventory credit via service_role.
 * Callers must pass the privileged admin client. Ownership is enforced here.
 */
export async function readAuthorizedCheckoutOwnHold(
  admin: SupabaseClient,
  input: {
    checkoutKey: string;
    authUserId: string | null;
  },
): Promise<CheckoutOwnHoldCredit> {
  const empty: CheckoutOwnHoldCredit = {
    authorized: false,
    checkoutId: null,
    attemptId: null,
    heldByProduct: new Map(),
    phase: "absent",
    expiresAt: null,
  };

  let key: string;
  try {
    key = assertCheckoutIdempotencyKey(input.checkoutKey);
  } catch {
    return empty;
  }

  const checkout = await admin
    .from("checkouts")
    .select("id, user_id, status")
    .eq("idempotency_key", key)
    .maybeSingle();

  if (checkout.error) {
    console.error("checkout own-hold read failed", {
      code: checkout.error.code ?? null,
    });
    return empty;
  }

  const row = checkout.data;
  if (!row || typeof row.id !== "string") {
    return { ...empty, authorized: true, phase: "absent" };
  }

  const checkoutUserId =
    typeof row.user_id === "string" ? row.user_id : null;
  const allowed = await authorizeCheckoutIdentityAccess({
    checkoutUserId,
    authUserId: input.authUserId,
    idempotencyKey: key,
  });

  if (!allowed) {
    return { ...empty, phase: "unauthorized" };
  }

  if (row.status === "completed") {
    return {
      authorized: true,
      checkoutId: row.id,
      attemptId: null,
      heldByProduct: new Map(),
      phase: "completed",
      expiresAt: null,
    };
  }

  const openAttempt = await admin
    .from("payment_attempts")
    .select("id, status, dispatch_state, hold_expires_at")
    .eq("checkout_id", row.id)
    .in("status", ["prepared", "sending", "awaiting", "needs_review"])
    .limit(1)
    .maybeSingle();

  const attempt = openAttempt.data;
  if (!attempt || typeof attempt.id !== "string") {
    return {
      authorized: true,
      checkoutId: row.id,
      attemptId: null,
      heldByProduct: new Map(),
      phase: "absent",
      expiresAt: null,
    };
  }

  const held = await admin
    .from("checkout_items")
    .select("product_id, quantity")
    .eq("payment_attempt_id", attempt.id)
    .eq("reservation_status", "held");

  const heldByProduct = new Map<string, number>();
  for (const item of held.data ?? []) {
    if (!item || typeof item.product_id !== "string") continue;
    if (!UUID_TEXT.test(item.product_id)) continue;
    const quantity = Number(item.quantity);
    if (Number.isInteger(quantity) && quantity > 0) {
      heldByProduct.set(item.product_id.toLowerCase(), quantity);
    }
  }

  const bankTouched =
    attempt.status !== "prepared"
    || attempt.dispatch_state !== "unsent";

  return {
    authorized: true,
    checkoutId: row.id,
    attemptId: attempt.id,
    heldByProduct,
    phase: bankTouched ? "bank_active" : "held",
    expiresAt:
      typeof attempt.hold_expires_at === "string"
        ? attempt.hold_expires_at
        : null,
  };
}
