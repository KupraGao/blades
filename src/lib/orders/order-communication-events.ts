// Facts a later email or SMS channel can deliver. This module does not
// send, queue, or choose a provider. A new channel subscribes to the same
// events without rewriting checkout or payment code.

export type OrderCommunicationEventType =
  | "order_received"
  | "payment_confirmed"
  | "admin_paid_order_notification"
  | "contract_confirmed"
  | "ready_for_pickup"
  | "dispatched"
  | "order_cancelled"
  | "refund_confirmed";

export type OrderCommunicationState = {
  orderId: string;
  status: string | null;
  fulfillmentMethod: string | null;
  paymentStatus: string | null;
  contractConfirmedAt: string | null;
};

export type OrderCommunicationEvent = {
  type: OrderCommunicationEventType;
  orderId: string;
};

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function deriveOrderCommunicationEvents(
  input: OrderCommunicationState,
): OrderCommunicationEvent[] {
  const orderId = text(input.orderId);
  if (!orderId) return [];

  const events: OrderCommunicationEventType[] = ["order_received"];
  const paid = input.paymentStatus === "paid";
  const accepted = paid && text(input.contractConfirmedAt) !== null;
  const cancelled = input.status === "cancelled";

  if (paid) events.push("payment_confirmed");
  if (paid && !accepted && !cancelled) events.push("admin_paid_order_notification");
  if (accepted) events.push("contract_confirmed");
  if (input.status === "ready_for_pickup" && input.fulfillmentMethod === "pickup") {
    events.push("ready_for_pickup");
  }
  if (input.status === "shipped" && input.fulfillmentMethod === "delivery") {
    events.push("dispatched");
  }
  if (cancelled) events.push("order_cancelled");
  if (input.paymentStatus === "refunded") events.push("refund_confirmed");

  return events.map((type) => ({ type, orderId }));
}
