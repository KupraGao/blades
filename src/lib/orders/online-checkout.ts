import { SupabaseClient } from "@supabase/supabase-js";

import { orderError } from "@/lib/i18n/localize-storefront-message";
import {
  buildCreateCheckoutOrderArgs,
  mapCreateCheckoutOrderRpcError,
} from "@/lib/orders/create-checkout-order-record";
import type { CreateOrderItemInput, FulfillmentMethod } from "@/lib/orders/validate-order";
import type { PaymentMethod } from "@/lib/orders/payment-rules";
import { createOnlineAttemptBogOrder } from "@/lib/orders/prepare-bog-create-order";
import { readBankOrderDispatch } from "@/lib/payments/bog/bank-order-dispatch";
import {
  isCheckoutPaymentSimulationEnabled,
  runSimulatedBankAttempt,
  type CheckoutSimulationScenario,
} from "@/lib/payments/bog/checkout-payment-simulation";
import { readBankPaymentRedirectUrl } from "@/lib/payments/bog/payment-redirect";
import { isRecord } from "@/lib/payments/bog/http";

export const BEGIN_ONLINE_CHECKOUT_RPC = "begin_online_checkout";
export const CLAIM_PAYMENT_ATTEMPT_RPC = "claim_payment_attempt_send";
export const RECORD_PAYMENT_ATTEMPT_RPC = "record_payment_attempt_result";

export type PurchasedLine = {
  productId: string;
  quantity: number;
};

export type OnlineCheckoutStart =
  | { kind: "legacy_order"; orderId: string }
  | {
      kind: "already_paid";
      checkoutId: string;
      orderId: string;
      lines: PurchasedLine[];
    }
  | {
      kind: "attempt_ready";
      checkoutId: string;
      attemptId: string;
      lines: PurchasedLine[];
    }
  | {
      kind: "redirect_ready";
      checkoutId: string;
      attemptId: string;
      redirectUrl: string;
      lines: PurchasedLine[];
    }
  | {
      kind: "awaiting" | "needs_review";
      checkoutId: string;
      attemptId: string;
      lines: PurchasedLine[];
    };

type CheckoutRpcInput = {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string | null;
  customerNote?: string;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  userId: string | null;
  items: CreateOrderItemInput[];
  idempotencyKey: string;
  confirmedQuote?: {
    total: string;
    lines: Array<{ productId: string; unitPrice: string }>;
  };
};

function readLines(value: unknown): PurchasedLine[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((line) => {
    if (!isRecord(line) || typeof line.product_id !== "string") {
      return [];
    }

    const quantity = Number(line.quantity);

    if (!Number.isInteger(quantity) || quantity < 1) {
      return [];
    }

    return [{ productId: line.product_id, quantity }];
  });
}

function readStart(data: unknown): OnlineCheckoutStart {
  if (!isRecord(data) || typeof data.result !== "string") {
    throw orderError("orderErrorSaveOrder");
  }

  if (data.result === "legacy_order" && typeof data.order_id === "string") {
    return { kind: "legacy_order", orderId: data.order_id };
  }

  const checkoutId = typeof data.checkout_id === "string" ? data.checkout_id : "";
  const attemptId = typeof data.attempt_id === "string" ? data.attempt_id : "";
  const lines = readLines(data.lines);

  if (data.result === "already_paid" && checkoutId && typeof data.order_id === "string") {
    return { kind: "already_paid", checkoutId, orderId: data.order_id, lines };
  }

  if (!checkoutId) {
    throw orderError("orderErrorSaveOrder");
  }

  if (data.result === "attempt_ready" && attemptId) {
    return { kind: "attempt_ready", checkoutId, attemptId, lines };
  }

  const redirectUrl = readBankPaymentRedirectUrl(data.redirect_url);

  if (data.result === "redirect_ready" && attemptId && redirectUrl) {
    return { kind: "redirect_ready", checkoutId, attemptId, redirectUrl, lines };
  }

  if ((data.result === "awaiting" || data.result === "needs_review") && attemptId) {
    return { kind: data.result, checkoutId, attemptId, lines };
  }

  throw orderError("orderErrorSaveOrder");
}

function mapRpcError(error: { message?: string }): never {
  throw mapCreateCheckoutOrderRpcError(error.message ?? "");
}

export async function beginOnlineCheckout(
  supabase: SupabaseClient,
  input: CheckoutRpcInput,
): Promise<OnlineCheckoutStart> {
  const { data, error } = await supabase.rpc(
    BEGIN_ONLINE_CHECKOUT_RPC,
    buildCreateCheckoutOrderArgs(input),
  );

  if (error) {
    console.error("begin_online_checkout failed", { code: error.code ?? null });
    mapRpcError(error);
  }

  return readStart(data);
}

/**
 * Confirms a legacy_order RPC hit is already paid for this exact checkout key.
 * Paid replay must not start a new bank Create Order.
 */
export async function readPaidLegacyCheckoutOrder(
  supabase: SupabaseClient,
  orderId: string,
  expectedIdempotencyKey: string,
): Promise<{ orderId: string } | null> {
  const { data, error } = await supabase
    .from("orders")
    .select("id, payment_status, idempotency_key")
    .eq("id", orderId)
    .maybeSingle();

  if (error) {
    console.error("paid legacy order read failed", { code: error.code ?? null });
    return null;
  }

  if (!isRecord(data) || typeof data.id !== "string") {
    return null;
  }

  if (data.payment_status !== "paid") {
    return null;
  }

  if (typeof data.idempotency_key !== "string") {
    return null;
  }

  if (data.idempotency_key.trim().toLowerCase() !== expectedIdempotencyKey) {
    return null;
  }

  return { orderId: data.id };
}

async function recordAttempt(
  supabase: SupabaseClient,
  attemptId: string,
  outcome: "unsent" | "uncertain" | "accepted",
  bogOrderId?: string,
  redirectUrl?: string,
): Promise<"released" | "awaiting" | "accepted" | "needs_review" | null> {
  const { data, error } = await supabase.rpc(RECORD_PAYMENT_ATTEMPT_RPC, {
    p_attempt_id: attemptId,
    p_outcome: outcome,
    p_bog_order_id: bogOrderId ?? null,
    p_redirect_url: redirectUrl ?? null,
  });

  if (error) {
    console.error("record_payment_attempt_result failed", {
      code: error.code ?? null,
    });
    return null;
  }

  if (!isRecord(data) || typeof data.result !== "string") {
    return null;
  }

  if (
    data.result === "released"
    || data.result === "awaiting"
    || data.result === "accepted"
    || data.result === "needs_review"
  ) {
    return data.result;
  }

  return null;
}

export type AttemptPaymentResult =
  | { type: "redirect"; redirectUrl: string }
  | { type: "status" }
  | { type: "released" };

export async function startOnlineAttemptPayment(
  supabase: SupabaseClient,
  attemptId: string,
  checkoutId: string,
  scenario: CheckoutSimulationScenario | null = null,
): Promise<AttemptPaymentResult> {
  try {
    if (scenario && isCheckoutPaymentSimulationEnabled()) {
      await runSimulatedBankAttempt(supabase, attemptId, scenario);
      return { type: "status" };
    }

    const payment = await createOnlineAttemptBogOrder(attemptId, checkoutId, async () => {
      const { data, error } = await supabase.rpc(CLAIM_PAYMENT_ATTEMPT_RPC, {
        p_attempt_id: attemptId,
      });

      if (error) {
        throw error;
      }

      if (!isRecord(data) || data.result !== "claimed") {
        const redirectUrl = readBankPaymentRedirectUrl(data && isRecord(data) ? data.redirect_url : null);

        if (redirectUrl) {
          throw Object.assign(new Error("redirect_ready"), { redirectUrl });
        }

        throw new Error("payment:attempt_busy");
      }
    });

    const redirectUrl = readBankPaymentRedirectUrl(payment.redirectUrl);

    if (!redirectUrl || !payment.orderId) {
      const recorded = await recordAttempt(supabase, attemptId, "uncertain");
      return recorded === "awaiting" ? { type: "status" } : { type: "released" };
    }

    await recordAttempt(supabase, attemptId, "accepted", payment.orderId, redirectUrl);
    return { type: "redirect", redirectUrl };
  } catch (error) {
    if (error instanceof Error && "redirectUrl" in error) {
      const redirectUrl = readBankPaymentRedirectUrl(
        (error as { redirectUrl?: unknown }).redirectUrl,
      );

      if (redirectUrl) {
        return { type: "redirect", redirectUrl };
      }
    }

    if (readBankOrderDispatch(error) === "unsent") {
      await recordAttempt(supabase, attemptId, "unsent");
      return { type: "released" };
    }

    const recorded = await recordAttempt(supabase, attemptId, "uncertain");
    // Uncertain Create Order releases inventory; keep finance attempt server-side.
    return recorded === "awaiting" ? { type: "status" } : { type: "released" };
  }
}
