import type { PaymentMethod } from "@/lib/orders/payment-rules";
import { readBankPaymentRedirectUrl } from "@/lib/payments/bog/payment-redirect";

export type CheckoutPaymentNavigation =
  | { type: "bank"; redirectUrl: string }
  | { type: "success" }
  | { type: "status" }
  | { type: "error"; messageCode: "orderErrorPaymentStartFailed" };

/**
 * Decides where Checkout goes after the server action returns.
 * Online orders leave the store only for a validated bank URL.
 * Pay at pickup keeps the existing success page.
 */
export function resolveCheckoutPaymentNavigation(input: {
  paymentMethod: PaymentMethod;
  paymentRedirectUrl?: string | null;
  showPaymentStatus?: boolean;
  paymentCompleted?: boolean;
}): CheckoutPaymentNavigation {
  if (input.paymentMethod !== "online") {
    return { type: "success" };
  }
  // Server-confirmed paid terminal for this checkout key. No bank request.
  if (input.paymentCompleted === true) {
    return { type: "success" };
  }
  if (input.showPaymentStatus === true) return { type: "status" };

  const redirectUrl = readBankPaymentRedirectUrl(input.paymentRedirectUrl);

  if (!redirectUrl) {
    return { type: "error", messageCode: "orderErrorPaymentStartFailed" };
  }

  return { type: "bank", redirectUrl };
}
