import type { SupabaseClient } from "@supabase/supabase-js";

import { tagBankOrderDispatch } from "@/lib/payments/bog/bank-order-dispatch";
import { BogError } from "@/lib/payments/bog/errors";

export const CHECKOUT_TEST_PROJECT_HOST = "iardzinooopwrdekrpbx.supabase.co";
const PRODUCTION_PROJECT_REF = "kkdbbhddjfcacvtlitmw";

export type CheckoutSimulationScenario = "http400" | "rejected" | "completed";

function projectHost(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";

  try {
    return new URL(raw).host;
  } catch {
    return null;
  }
}

export function isCheckoutPaymentSimulationEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") {
    return false;
  }

  if (process.env.CHECKOUT_PAYMENT_SIMULATION !== "test") {
    return false;
  }

  const host = projectHost();
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  if (host !== CHECKOUT_TEST_PROJECT_HOST) {
    return false;
  }

  if (raw.includes(PRODUCTION_PROJECT_REF)) {
    return false;
  }

  return true;
}

export function readCheckoutSimulationScenario(
  value: unknown,
): CheckoutSimulationScenario | null {
  if (!isCheckoutPaymentSimulationEnabled()) {
    return null;
  }

  if (value === "http400" || value === "rejected" || value === "completed") {
    return value;
  }

  return null;
}

export async function runSimulatedBankAttempt(
  supabase: SupabaseClient,
  attemptId: string,
  scenario: CheckoutSimulationScenario,
): Promise<void> {
  if (!isCheckoutPaymentSimulationEnabled()) {
    throw new Error("payment:simulation_disabled");
  }

  const claimed = await supabase.rpc("claim_payment_attempt_send", {
    p_attempt_id: attemptId,
  });

  if (claimed.error || !claimed.data || (claimed.data as { result?: unknown }).result !== "claimed") {
    throw claimed.error ?? new Error("payment:attempt_busy");
  }

  if (scenario === "http400") {
    throw tagBankOrderDispatch(
      new BogError("network", "Simulated BOG HTTP 400.", { status: 400 }),
      "uncertain",
    );
  }

  const attempt = await supabase
    .from("payment_attempts")
    .select("amount")
    .eq("id", attemptId)
    .single();

  if (attempt.error || attempt.data?.amount === undefined || attempt.data?.amount === null) {
    throw attempt.error ?? new Error("payment:simulation_amount_missing");
  }

  const amount = String(attempt.data.amount);
  const providerOrderId = `sim${scenario === "rejected" ? "rej" : "ok"}${attemptId.replace(/-/g, "").slice(0, 16)}`;
  const receipt = await supabase.rpc("apply_checkout_payment_receipt", {
    p_provider_order_id: providerOrderId,
    p_external_order_id: attemptId,
    p_receipt_status: scenario === "rejected" ? "rejected" : "completed",
    p_request_amount: amount,
    p_transfer_amount: scenario === "rejected" ? "0" : amount,
    p_refund_amount: "0",
    p_currency_code: "GEL",
    p_reject_reason: scenario === "rejected" ? "simulated_rejected" : null,
  });

  if (receipt.error) {
    throw receipt.error;
  }
}
