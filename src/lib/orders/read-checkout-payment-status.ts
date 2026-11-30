import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { canReadCheckoutOrder, isCheckoutOrderId } from "@/lib/orders/checkout-order-access";
import { verifyOrderAccessProof } from "@/lib/orders/order-access-proof";
import { isRecord } from "@/lib/payments/bog/http";
import {
  isWithinReconciliationCooldown,
} from "@/lib/payments/bog/reconcile-schedule";
import { reconcileStoredBogPayment } from "@/lib/payments/bog/reconcile-payment";

export type CheckoutPaymentViewState =
  | "unavailable"
  | "paid"
  | "pending"
  | "failed"
  | "refund_pending"
  | "refunded";

export type CheckoutPaymentView = {
  state: CheckoutPaymentViewState;
  orderNumber: string | null;
  orderId: string | null;
  checkoutId: string | null;
  /** Present only when server-confirmed paid; used for matching key clear. */
  idempotencyKey: string | null;
  purchasedLines: { productId: string; quantity: number }[];
};

export function mapStoredPaymentStatus(
  status: string | null,
): Exclude<CheckoutPaymentViewState, "unavailable"> {
  if (status === "paid") {
    return "paid";
  }

  if (status === "failed") {
    return "failed";
  }

  if (status === "refund_pending") {
    return "refund_pending";
  }

  if (status === "refunded") {
    return "refunded";
  }

  return "pending";
}

function unavailable(): CheckoutPaymentView {
  return {
    state: "unavailable",
    orderNumber: null,
    orderId: null,
    checkoutId: null,
    idempotencyKey: null,
    purchasedLines: [],
  };
}

function readIdempotencyKey(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const key = value.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
    ? key
    : null;
}

/**
 * Reads stored payment status for the signed-in owner or an unclaimed guest
 * order with valid proof. The bank return URL carries no payment status.
 */
export async function readCheckoutPaymentStatus(
  orderId: string,
): Promise<CheckoutPaymentView> {
  const requestedOrderId = orderId?.trim() ?? "";

  if (!isCheckoutOrderId(requestedOrderId)) {
    return unavailable();
  }

  const [user, hasGuestProof] = await Promise.all([
    getAuthUser(),
    verifyOrderAccessProof(requestedOrderId),
  ]);

  if (!user && !hasGuestProof) {
    return unavailable();
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id, order_number, payment_status, payment_method, user_id, idempotency_key, checkout_id")
    .eq("id", requestedOrderId)
    .maybeSingle();

  if (error) {
    console.error("checkout payment status read failed", {
      code: error.code ?? null,
    });
    return unavailable();
  }

  if (
    data
    && typeof data.id === "string"
    && data.id.toLowerCase() === requestedOrderId.toLowerCase()
    && data.payment_method === "online"
    && canReadCheckoutOrder(data.user_id, user?.id ?? null, hasGuestProof)
  ) {
    const paymentStatus =
      typeof data.payment_status === "string" ? data.payment_status : null;
    const orderNumber =
      typeof data.order_number === "number" || typeof data.order_number === "string"
        ? String(data.order_number)
        : null;
    const state = mapStoredPaymentStatus(paymentStatus);
    const checkoutId = typeof data.checkout_id === "string" ? data.checkout_id : null;

    return {
      state,
      orderNumber,
      orderId: data.id,
      checkoutId,
      idempotencyKey: state === "paid" ? readIdempotencyKey(data.idempotency_key) : null,
      purchasedLines: [],
    };
  }

  if (data) {
    return unavailable();
  }

  return readTechnicalCheckout(supabase, requestedOrderId, user?.id ?? null, hasGuestProof);
}

const STATUS_RECHECK_MS = 20_000;

async function readTechnicalCheckout(
  supabase: ReturnType<typeof createAdminClient>,
  checkoutId: string,
  userId: string | null,
  hasGuestProof: boolean,
): Promise<CheckoutPaymentView> {
  const checkout = await supabase
    .from("checkouts")
    .select("id, user_id, status, idempotency_key")
    .eq("id", checkoutId)
    .maybeSingle();

  if (checkout.error || !checkout.data || !canReadCheckoutOrder(checkout.data.user_id, userId, hasGuestProof)) {
    return unavailable();
  }

  const attempt = await supabase
    .from("payment_attempts")
    .select("id, status, bog_order_id, updated_at")
    .eq("checkout_id", checkoutId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (attempt.error || !attempt.data) {
    return unavailable();
  }

  const bogOrderId = typeof attempt.data.bog_order_id === "string" ? attempt.data.bog_order_id : "";
  if (bogOrderId && (attempt.data.status === "awaiting" || attempt.data.status === "sending")) {
    const observed = await supabase
      .from("payment_events")
      .select("created_at")
      .eq("payment_attempt_id", attempt.data.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const observedAt = isRecord(observed.data) && typeof observed.data.created_at === "string"
      ? observed.data.created_at
      : null;
    if (!isWithinReconciliationCooldown(observedAt, Date.now(), STATUS_RECHECK_MS)) {
      await reconcileStoredBogPayment(attempt.data.id);
    }
  }

  const order = await supabase
    .from("orders")
    .select("id, order_number, payment_status, idempotency_key")
    .eq("checkout_id", checkoutId)
    .maybeSingle();
  const items = await supabase
    .from("checkout_items")
    .select("product_id, quantity, reservation_status")
    .eq("payment_attempt_id", attempt.data.id);
  const purchasedLines = (items.data ?? []).flatMap((item) => {
    if (!isRecord(item) || typeof item.product_id !== "string") return [];
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return [];
    if (item.reservation_status !== "consumed") return [];
    return [{ productId: item.product_id, quantity }];
  });

  if (order.data && typeof order.data.id === "string") {
    const orderNumber = typeof order.data.order_number === "number" || typeof order.data.order_number === "string"
      ? String(order.data.order_number)
      : null;
    return {
      state: "paid",
      orderNumber,
      orderId: order.data.id,
      checkoutId,
      idempotencyKey:
        readIdempotencyKey(order.data.idempotency_key)
        ?? readIdempotencyKey(checkout.data.idempotency_key),
      purchasedLines,
    };
  }

  const status = typeof attempt.data.status === "string" ? attempt.data.status : "";
  const state = status === "rejected" ? "failed" : "pending";
  return {
    state,
    orderNumber: null,
    orderId: null,
    checkoutId,
    idempotencyKey: null,
    purchasedLines: [],
  };
}
