"use server";

import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { GUEST_CLAIM_PAYMENT_FILTER, isCheckoutOrderId } from "@/lib/orders/checkout-order-access";
import { clearOrderAccessProof, verifyOrderAccessProof } from "@/lib/orders/order-access-proof";
import { createAdminClient } from "@/lib/supabase/admin";

// =================================================
// CLAIM GUEST ORDER (S6C Step 2)
// =================================================
// Requires authenticated Customer + valid order-access
// proof for this exact orderId. Never trusts client
// user_id. Never authorizes by email alone.
// =================================================

export type ClaimGuestOrderResult =
  | {
      success: true;
    }
  | {
      success: false;
      error: "unauthorized" | "forbidden" | "failed";
    };

export async function claimGuestOrder(
  orderId: string,
): Promise<ClaimGuestOrderResult> {
  const trimmedId = typeof orderId === "string" ? orderId.trim() : "";

  if (!isCheckoutOrderId(trimmedId)) {
    return {
      success: false,
      error: "forbidden",
    };
  }

  const user = await getAuthUser();

  if (!user) {
    return {
      success: false,
      error: "unauthorized",
    };
  }

  const supabase = createAdminClient();
  if (await verifyOrderAccessProof(trimmedId)) {
    const { data: claimedRows, error: claimError } = await supabase
      .from("orders")
      .update({ user_id: user.id })
      .eq("id", trimmedId)
      .is("user_id", null)
      .or(GUEST_CLAIM_PAYMENT_FILTER)
      .select("id");

    if (claimError) {
      console.error("claimGuestOrder update failed", { code: claimError.code ?? null });
      return { success: false, error: "failed" };
    }

    if (claimedRows?.length) {
      await clearOrderAccessProof(trimmedId);
      revalidatePath("/account");
      return { success: true };
    }
  }

  // A retry after the cookie was cleared may still succeed for the owner.
  const { data: ownedOrder, error: readError } = await supabase
    .from("orders")
    .select("id")
    .eq("id", trimmedId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (readError) return { success: false, error: "failed" };
  if (!ownedOrder) return { success: false, error: "forbidden" };

  await clearOrderAccessProof(trimmedId);
  return { success: true };
}
