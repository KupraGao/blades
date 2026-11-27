// Customer-facing order and contract lifecycle.
// Order receipt, payment, and contract confirmation stay separate.
// This module does not send email, write the database, or choose when a
// contract is concluded.

export type OrderPaymentView =
  | "unpaid_online"
  | "pending"
  | "paid"
  | "failed"
  | "refund_pending"
  | "refunded"
  | "pay_at_pickup"
  | "unknown";

export type ContractAcceptanceView =
  | "not_issued"
  | "awaiting_acceptance"
  | "accepted";

export type OrderLifecycleView = {
  orderReceived: true;
  payment: OrderPaymentView;
  contract: ContractAcceptanceView;
  contractConfirmationIssued: boolean;
};

const PAYMENT_COPY_KEY = {
  unpaid_online: "orderPaymentUnpaidOnline",
  pending: "orderPaymentPending",
  paid: "orderPaymentPaid",
  failed: "orderPaymentFailed",
  refund_pending: "orderPaymentRefundPending",
  refunded: "orderPaymentRefunded",
  pay_at_pickup: "orderPaymentPayAtPickup",
  unknown: "orderPaymentUnknown",
} as const;

export type OrderPaymentCopyKey =
  (typeof PAYMENT_COPY_KEY)[OrderPaymentView];

export function presentOrderLifecycle(input: {
  paymentMethod: unknown;
  paymentStatus: unknown;
  contractConfirmedAt?: unknown;
}): OrderLifecycleView {
  const method = typeof input.paymentMethod === "string" ? input.paymentMethod : null;
  const status = typeof input.paymentStatus === "string" ? input.paymentStatus : null;

  let payment: OrderPaymentView = "unknown";
  if (status === "paid") payment = "paid";
  else if (status === "failed") payment = "failed";
  else if (status === "refund_pending") payment = "refund_pending";
  else if (status === "refunded") payment = "refunded";
  else if (method === "pay_at_pickup") payment = "pay_at_pickup";
  else if (method === "online" && status === "pending") payment = "pending";
  else if (method === "online" && (status === "unpaid" || status === null)) {
    payment = "unpaid_online";
  }

  const confirmedAt = text(input.contractConfirmedAt);
  const contract: ContractAcceptanceView =
    payment === "paid" && confirmedAt
      ? "accepted"
      : payment === "paid"
        ? "awaiting_acceptance"
        : "not_issued";

  return {
    orderReceived: true,
    payment,
    contract,
    contractConfirmationIssued: contract === "accepted",
  };
}

export function orderPaymentCopyKey(view: OrderLifecycleView): OrderPaymentCopyKey {
  return PAYMENT_COPY_KEY[view.payment];
}

export function orderContractCopyKey(view: OrderLifecycleView):
  | "orderContractAccepted"
  | "orderContractAwaitingAcceptance"
  | "orderContractConfirmationNotIssued" {
  if (view.contract === "accepted") return "orderContractAccepted";
  if (view.contract === "awaiting_acceptance") return "orderContractAwaitingAcceptance";
  return "orderContractConfirmationNotIssued";
}

export type OrderReceivedNotice = {
  type: "order_received";
  orderId: string;
  orderNumber: string;
  currency: "GEL";
  itemTotal: string;
  deliveryCharge: "0";
  fulfillmentMethod: "delivery" | "pickup";
  paymentMethod: "online" | "pay_at_pickup";
  items: Array<{ title: string; quantity: number; unitPrice: string }>;
  customer: {
    name: string;
    phone: string;
    email: string | null;
    address: string | null;
  };
  termsVersion: null;
};

export type ContractConfirmationNotice =
  | {
      type: "contract_confirmed";
      ready: true;
      orderId: string;
      confirmedAt: string;
      currency: "GEL";
    }
  | {
      type: "contract_confirmed";
      ready: false;
      reason: "awaiting_admin_acceptance" | "payment_not_confirmed";
    };

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function money(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return null;
}

// B2.3 may send this only after create_checkout_order has committed, or
// returned, the order. Receipt is not payment and not contract confirmation.
export function buildOrderReceivedNotice(input: {
  orderId: unknown;
  orderNumber: unknown;
  itemTotal: unknown;
  fulfillmentMethod: unknown;
  paymentMethod: unknown;
  customerName: unknown;
  customerPhone: unknown;
  customerEmail?: unknown;
  customerAddress?: unknown;
  items: Array<{ title: unknown; quantity: unknown; unitPrice: unknown }>;
}): OrderReceivedNotice | null {
  const orderId = text(input.orderId);
  const orderNumber = money(input.orderNumber);
  const itemTotal = money(input.itemTotal);
  const fulfillmentMethod = input.fulfillmentMethod;
  const paymentMethod = input.paymentMethod;
  const customerName = text(input.customerName);
  const customerPhone = text(input.customerPhone);
  if (
    !orderId ||
    !orderNumber ||
    !itemTotal ||
    (fulfillmentMethod !== "delivery" && fulfillmentMethod !== "pickup") ||
    (paymentMethod !== "online" && paymentMethod !== "pay_at_pickup") ||
    !customerName ||
    !customerPhone ||
    input.items.length === 0
  ) {
    return null;
  }

  const items: OrderReceivedNotice["items"] = [];
  for (const item of input.items) {
    const title = text(item.title);
    const unitPrice = money(item.unitPrice);
    const quantity = typeof item.quantity === "number" ? item.quantity : Number(item.quantity);
    if (!title || !unitPrice || !Number.isInteger(quantity) || quantity < 1) return null;
    items.push({ title, quantity, unitPrice });
  }

  return {
    type: "order_received",
    orderId,
    orderNumber,
    currency: "GEL",
    itemTotal,
    deliveryCharge: "0",
    fulfillmentMethod,
    paymentMethod,
    items,
    customer: {
      name: customerName,
      phone: customerPhone,
      email: text(input.customerEmail),
      address: fulfillmentMethod === "pickup" ? null : text(input.customerAddress),
    },
    termsVersion: null,
  };
}

// The contract is concluded when an admin accepts a paid order.
// Payment evidence alone does not make this notice ready.
export function buildContractConfirmationNotice(input: {
  orderId: unknown;
  paymentStatus: unknown;
  contractConfirmedAt: unknown;
}): ContractConfirmationNotice {
  const orderId = text(input.orderId);
  const confirmedAt = text(input.contractConfirmedAt);
  if (input.paymentStatus === "paid" && orderId && confirmedAt) {
    return {
      type: "contract_confirmed",
      ready: true,
      orderId,
      confirmedAt,
      currency: "GEL",
    };
  }
  return {
    type: "contract_confirmed",
    ready: false,
    reason: input.paymentStatus === "paid"
      ? "awaiting_admin_acceptance"
      : "payment_not_confirmed",
  };
}

export type ContractAcceptanceDecision =
  | { action: "accept" }
  | { action: "already_accepted"; confirmedAt: string }
  | { action: "refuse"; reason: "not_paid" | "cancelled" | "missing" };

// Accept only a paid order that has not been cancelled and has no
// acceptance timestamp. A second call must not replace the first record.
export function decideContractAcceptance(input: {
  paymentStatus: unknown;
  status: unknown;
  contractConfirmedAt: unknown;
}): ContractAcceptanceDecision {
  const confirmedAt = text(input.contractConfirmedAt);
  if (!input.paymentStatus && !input.status && !confirmedAt) {
    return { action: "refuse", reason: "missing" };
  }
  if (confirmedAt) return { action: "already_accepted", confirmedAt };
  if (input.status === "cancelled") return { action: "refuse", reason: "cancelled" };
  if (input.paymentStatus !== "paid") return { action: "refuse", reason: "not_paid" };
  return { action: "accept" };
}
