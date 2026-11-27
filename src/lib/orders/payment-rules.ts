// =================================================
// PAYMENT METHOD RULES (checkout / createOrder)
// =================================================
// New orders:
//   delivery + online
//   pickup + online
// pay_at_pickup remains a historical value for existing orders.
// It is not a valid choice for a new order.
// Invalid:
//   delivery + pay_at_pickup
//   pickup + pay_at_pickup for a new order
//   cash_on_delivery / any other method — not supported
// =================================================

export type PaymentMethod = "online" | "pay_at_pickup";

export type FulfillmentMethodForPayment = "delivery" | "pickup";

export const DEFAULT_PAYMENT_METHOD: PaymentMethod = "online";

/** Authoritative create-order payment status for S7B (no provider yet). */
export const CREATE_ORDER_PAYMENT_STATUS = "unpaid" as const;

const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "online",
  "pay_at_pickup",
];

export function isPaymentMethod(
  value: unknown,
): value is PaymentMethod {
  return (
    typeof value === "string" &&
    (PAYMENT_METHODS as readonly string[]).includes(value)
  );
}

export function isValidFulfillmentPaymentCombination(
  fulfillmentMethod: FulfillmentMethodForPayment,
  paymentMethod: PaymentMethod,
): boolean {
  if (fulfillmentMethod === "delivery") {
    return paymentMethod === "online";
  }

  if (fulfillmentMethod === "pickup") {
    return paymentMethod === "online";
  }

  return false;
}
