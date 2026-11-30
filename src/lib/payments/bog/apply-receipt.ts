import { createAdminClient } from "@/lib/supabase/admin";

import { publishPaidOrderNotifications } from "@/lib/orders/order-notification";
import { isRecord } from "@/lib/payments/bog/http";

export const APPLY_CHECKOUT_PAYMENT_RECEIPT_RPC = "apply_checkout_payment_receipt";
const APPLY_BOG_PAYMENT_RECEIPT_RPC = "apply_bog_payment_receipt";

export type StoredReceiptInput = {
  orderId: string;
  providerOrderId: string;
  externalOrderId: string;
  receiptStatus: string;
  requestAmount: string;
  transferAmount: string;
  refundAmount: string;
  currencyCode: string;
};

function missingCheckoutRpc(error: { code?: string | null; message?: string | null }): boolean {
  return error.code === "PGRST202" || (error.message ?? "").includes(APPLY_CHECKOUT_PAYMENT_RECEIPT_RPC);
}

/**
 * Checkout attempts are applied first. A receipt that is not one of those
 * attempts keeps the historical order receipt function.
 */
export async function applyStoredBogReceipt(
  input: StoredReceiptInput,
): Promise<unknown> {
  const supabase = createAdminClient();
  const checkout = await supabase.rpc(APPLY_CHECKOUT_PAYMENT_RECEIPT_RPC, {
    p_provider_order_id: input.providerOrderId,
    p_external_order_id: input.externalOrderId,
    p_receipt_status: input.receiptStatus,
    p_request_amount: input.requestAmount,
    p_transfer_amount: input.transferAmount,
    p_refund_amount: input.refundAmount,
    p_currency_code: input.currencyCode,
    p_reject_reason: null,
  });

  if (!checkout.error && isRecord(checkout.data) && checkout.data.result !== "not_checkout_attempt") {
    await publishPaidOrderNotifications(checkout.data);
    return checkout.data;
  }

  if (checkout.error && !missingCheckoutRpc(checkout.error)) {
    throw checkout.error;
  }

  const { data, error } = await supabase.rpc(APPLY_BOG_PAYMENT_RECEIPT_RPC, {
    p_order_id: input.orderId,
    p_provider_order_id: input.providerOrderId,
    p_external_order_id: input.externalOrderId,
    p_receipt_status: input.receiptStatus,
    p_request_amount: input.requestAmount,
    p_transfer_amount: input.transferAmount,
    p_refund_amount: input.refundAmount,
    p_currency_code: input.currencyCode,
    p_reject_reason: null,
  });

  if (error) {
    throw error;
  }

  await publishPaidOrderNotifications(data);
  return data;
}
