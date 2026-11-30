"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import {
  authorizeCheckoutIdentityAccess,
  clearCheckoutAccessProof,
  issueCheckoutAccessProof,
} from "@/lib/orders/checkout-access-proof";
import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";
import {
  ensureCheckoutSelectionHold,
  releaseCheckoutSelectionHold,
  type CheckoutSelectionHold,
  type CheckoutSelectionHoldLine,
} from "@/lib/orders/checkout-selection-hold";
import { localizeStorefrontMessage } from "@/lib/i18n/localize-storefront-message";
import { ka } from "@/dictionaries/ka";
import { isRecord } from "@/lib/payments/bog/http";

export type EnsureCheckoutHoldResult =
  | { ok: true; hold: CheckoutSelectionHold }
  | { ok: false; messageCode: string };

export type ReleaseCheckoutHoldResult = {
  ok: true;
  result: "released" | "absent" | "bank_active" | "completed" | "forbidden";
};

function revalidateStorefrontAfterHoldRelease() {
  // Soft-nav catalogs can keep a stale sellable snapshot after reserved_quantity drops.
  revalidatePath("/", "layout");
  revalidatePath("/products");
  revalidatePath("/cart");
}

function isLine(value: unknown): value is CheckoutSelectionHoldLine {
  if (!value || typeof value !== "object") return false;
  const line = value as { productId?: unknown; quantity?: unknown };
  return (
    typeof line.productId === "string"
    && typeof line.quantity === "number"
    && Number.isInteger(line.quantity)
    && line.quantity >= 1
  );
}

export async function ensureCheckoutHoldAction(
  idempotencyKey: string,
  items: unknown,
): Promise<EnsureCheckoutHoldResult> {
  try {
    const key = assertCheckoutIdempotencyKey(idempotencyKey);
    if (!Array.isArray(items) || items.length === 0 || !items.every(isLine)) {
      return { ok: false, messageCode: "orderErrorCartEmpty" };
    }

    const user = await getAuthUser();
    const hold = await ensureCheckoutSelectionHold(createAdminClient(), {
      idempotencyKey: key,
      userId: user?.id ?? null,
      items,
    });
    // Guest (and session) ownership proof for later quote/session reads.
    await issueCheckoutAccessProof(key);
    return { ok: true, hold };
  } catch (error) {
    const code =
      error instanceof Error ? error.message.split("|")[0] : "orderErrorSaveOrder";
    const messageCode =
      code in ka ? code : "orderErrorSaveOrder";
    // Keep messageCode stable; UI localizes via dictionary.
    void localizeStorefrontMessage(messageCode, ka);
    return { ok: false, messageCode };
  }
}

export async function releaseCheckoutHoldAction(
  idempotencyKey: string,
): Promise<ReleaseCheckoutHoldResult> {
  try {
    const key = assertCheckoutIdempotencyKey(idempotencyKey);
    const user = await getAuthUser();
    const admin = createAdminClient();
    const checkout = await admin
      .from("checkouts")
      .select("user_id")
      .eq("idempotency_key", key)
      .maybeSingle();

    if (checkout.error) {
      return { ok: true, result: "absent" };
    }

    if (checkout.data && isRecord(checkout.data)) {
      const checkoutUserId =
        typeof checkout.data.user_id === "string" ? checkout.data.user_id : null;
      const allowed = await authorizeCheckoutIdentityAccess({
        checkoutUserId,
        authUserId: user?.id ?? null,
        idempotencyKey: key,
      });
      if (!allowed) {
        // Do not pretend absent: clearing the client key here would mint a new
        // Checkout Identity on re-enter while the old prepared hold remains.
        return { ok: true, result: "forbidden" };
      }
    } else {
      // No DB row: still require guest proof so strangers cannot probe keys.
      const allowed = await authorizeCheckoutIdentityAccess({
        checkoutUserId: null,
        authUserId: user?.id ?? null,
        idempotencyKey: key,
      });
      if (!allowed) {
        return { ok: true, result: "forbidden" };
      }
    }

    const result = await releaseCheckoutSelectionHold(admin, key);
    if (result === "released" || result === "absent") {
      await clearCheckoutAccessProof(key);
      revalidateStorefrontAfterHoldRelease();
    }
    return { ok: true, result };
  } catch {
    // Keep client identity so a later leave/TTL can retry the same key.
    return { ok: true, result: "forbidden" };
  }
}
