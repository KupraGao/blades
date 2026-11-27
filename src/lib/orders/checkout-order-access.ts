const ORDER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCheckoutOrderId(value: string): boolean {
  return ORDER_UUID.test(value);
}

export function canReadCheckoutOrder(
  ownerId: unknown,
  sessionUserId: string | null,
  hasGuestProof: boolean,
): boolean {
  if (ownerId === null) return hasGuestProof;

  return sessionUserId !== null && ownerId === sessionUserId;
}

// Keep the original ownership during an online attempt that Checkout can resume.
// Match this condition in the atomic claim query as well as in the success UI.
export const GUEST_CLAIM_PAYMENT_FILTER = [
  "payment_method.is.null",
  "payment_method.neq.online",
  "status.neq.pending",
  "payment_status.is.null",
  "payment_status.not.in.(unpaid,pending)",
].join(",");

export function isCheckoutPaymentInProgress(order: {
  payment_method: unknown;
  status: unknown;
  payment_status: unknown;
}): boolean {
  return order.payment_method === "online" && order.status === "pending" &&
    (order.payment_status === "unpaid" || order.payment_status === "pending");
}
