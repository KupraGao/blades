import type { SupabaseClient } from "@supabase/supabase-js";

import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";
import { orderError } from "@/lib/i18n/localize-storefront-message";
import { isRecord } from "@/lib/payments/bog/http";

export const ENSURE_CHECKOUT_SELECTION_HOLD_RPC = "ensure_checkout_selection_hold";
export const RELEASE_CHECKOUT_SELECTION_HOLD_RPC = "release_checkout_selection_hold";
export const RELEASE_EXPIRED_CHECKOUT_HOLDS_RPC = "release_expired_checkout_holds";

export type CheckoutSelectionHoldLine = {
  productId: string;
  quantity: number;
};

export type CheckoutSelectionHold =
  | {
      result: "held";
      checkoutId: string;
      attemptId: string;
      expiresAt: string;
      lines: CheckoutSelectionHoldLine[];
    }
  | {
      result: "bank_active";
      checkoutId: string;
      attemptId: string;
      expiresAt: string | null;
    }
  | {
      result: "already_paid";
      checkoutId: string;
    };

function readLines(value: unknown): CheckoutSelectionHoldLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((line) => {
    if (!isRecord(line) || typeof line.product_id !== "string") return [];
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return [];
    return [{ productId: line.product_id, quantity }];
  });
}

function mapRpcError(message: string): never {
  if (message.includes("hold_expired")) {
    throw orderError("orderErrorCheckoutHoldExpired");
  }
  if (message.includes("insufficient_stock")) {
    throw orderError("orderErrorInsufficientStock");
  }
  if (message.includes("empty_cart")) {
    throw orderError("orderErrorCartEmpty");
  }
  throw orderError("orderErrorSaveOrder");
}

export async function ensureCheckoutSelectionHold(
  supabase: SupabaseClient,
  input: {
    idempotencyKey: string;
    userId: string | null;
    items: CheckoutSelectionHoldLine[];
  },
): Promise<CheckoutSelectionHold> {
  const key = assertCheckoutIdempotencyKey(input.idempotencyKey);
  const { data, error } = await supabase.rpc(ENSURE_CHECKOUT_SELECTION_HOLD_RPC, {
    p_idempotency_key: key,
    p_user_id: input.userId,
    p_items: input.items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
    })),
  });

  if (error) {
    console.error("ensure_checkout_selection_hold failed", { code: error.code ?? null });
    mapRpcError(error.message ?? "");
  }

  if (!isRecord(data) || typeof data.result !== "string") {
    throw orderError("orderErrorSaveOrder");
  }

  if (data.result === "already_paid" && typeof data.checkout_id === "string") {
    return { result: "already_paid", checkoutId: data.checkout_id };
  }

  if (
    (data.result === "held" || data.result === "bank_active")
    && typeof data.checkout_id === "string"
    && typeof data.attempt_id === "string"
  ) {
    const expiresAt =
      typeof data.expires_at === "string" ? data.expires_at : null;
    if (data.result === "held") {
      if (!expiresAt) throw orderError("orderErrorSaveOrder");
      return {
        result: "held",
        checkoutId: data.checkout_id,
        attemptId: data.attempt_id,
        expiresAt,
        lines: readLines(data.lines),
      };
    }
    return {
      result: "bank_active",
      checkoutId: data.checkout_id,
      attemptId: data.attempt_id,
      expiresAt,
    };
  }

  throw orderError("orderErrorSaveOrder");
}

export async function releaseCheckoutSelectionHold(
  supabase: SupabaseClient,
  idempotencyKey: string,
): Promise<"released" | "absent" | "bank_active" | "completed"> {
  const key = assertCheckoutIdempotencyKey(idempotencyKey);
  const { data, error } = await supabase.rpc(RELEASE_CHECKOUT_SELECTION_HOLD_RPC, {
    p_idempotency_key: key,
  });

  if (error) {
    console.error("release_checkout_selection_hold failed", { code: error.code ?? null });
    return "absent";
  }

  if (!isRecord(data) || typeof data.result !== "string") {
    return "absent";
  }

  if (
    data.result === "released"
    || data.result === "absent"
    || data.result === "bank_active"
    || data.result === "completed"
  ) {
    return data.result;
  }

  return "absent";
}

export async function releaseExpiredCheckoutHolds(
  supabase: SupabaseClient,
): Promise<number> {
  const { data, error } = await supabase.rpc(RELEASE_EXPIRED_CHECKOUT_HOLDS_RPC);
  if (error) {
    console.error("release_expired_checkout_holds failed", { code: error.code ?? null });
    return 0;
  }
  const count = Number(data);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

/**
 * Sellable reads must not wait for Checkout RPCs or the daily Hobby cron.
 * Opportunistically release expired prepared+unsent holds before stock is shown.
 */
export async function releaseExpiredHoldsBeforeSellableRead(
  supabase: SupabaseClient,
): Promise<number> {
  return releaseExpiredCheckoutHolds(supabase);
}

export function remainingHoldMs(expiresAt: string, nowMs = Date.now()): number {
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return 0;
  return Math.max(0, expiresMs - nowMs);
}

export function formatHoldCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Client hold banner state. "expired_released" only after a confirmed release. */
export type CheckoutHoldUiPhase =
  | "pending"
  | "active"
  | "expired_released"
  | "bank_active";

export function holdUiFromEnsureResult(hold: CheckoutSelectionHold): {
  phase: Exclude<CheckoutHoldUiPhase, "pending" | "expired_released">;
  expiresAt: string | null;
} {
  if (hold.result === "held") {
    return { phase: "active", expiresAt: hold.expiresAt };
  }
  // Bank-touched / paid: never drive the "reserve released" TTL banner.
  return { phase: "bank_active", expiresAt: null };
}

export function shouldRestartHoldAfterRelease(
  releaseResult:
    | "released"
    | "absent"
    | "bank_active"
    | "completed"
    | "forbidden",
): boolean {
  // "forbidden" keeps the client Checkout Identity so we do not orphan a hold.
  return releaseResult === "released" || releaseResult === "absent";
}
