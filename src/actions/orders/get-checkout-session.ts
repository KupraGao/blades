"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";
import { readAuthorizedCheckoutOwnHold } from "@/lib/orders/read-checkout-own-hold";

export type CheckoutSessionPhase =
  | "absent"
  | "held"
  | "bank_active"
  | "completed"
  | "unauthorized"
  | "invalid";

export type CheckoutSessionResult = {
  phase: CheckoutSessionPhase;
  checkoutId: string | null;
  attemptId: string | null;
  expiresAt: string | null;
  lines: Array<{ productId: string; quantity: number }>;
};

/**
 * Authoritative Checkout Identity state for UI mirroring.
 * Does not release, begin payment, or mint a new identity.
 */
export async function getCheckoutSessionAction(
  checkoutKey: string,
): Promise<CheckoutSessionResult> {
  try {
    assertCheckoutIdempotencyKey(checkoutKey);
  } catch {
    return {
      phase: "invalid",
      checkoutId: null,
      attemptId: null,
      expiresAt: null,
      lines: [],
    };
  }

  const user = await getAuthUser();
  const ownHold = await readAuthorizedCheckoutOwnHold(createAdminClient(), {
    checkoutKey,
    authUserId: user?.id ?? null,
  });

  const lines = Array.from(ownHold.heldByProduct.entries()).map(
    ([productId, quantity]) => ({ productId, quantity }),
  );

  return {
    phase: ownHold.phase,
    checkoutId: ownHold.checkoutId,
    attemptId: ownHold.attemptId,
    expiresAt: ownHold.expiresAt,
    lines,
  };
}
