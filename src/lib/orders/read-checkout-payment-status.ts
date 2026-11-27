import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { canReadCheckoutOrder, isCheckoutOrderId } from "@/lib/orders/checkout-order-access";
import { verifyOrderAccessProof } from "@/lib/orders/order-access-proof";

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
  return { state: "unavailable", orderNumber: null };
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
    .select("id, order_number, payment_status, payment_method, user_id")
    .eq("id", requestedOrderId)
    .maybeSingle();

  if (error) {
    console.error("checkout payment status read failed", {
      code: error.code ?? null,
    });
    return unavailable();
  }

  if (
    !data ||
    typeof data.id !== "string" ||
    data.id.toLowerCase() !== requestedOrderId.toLowerCase() ||
    data.payment_method !== "online" ||
    !canReadCheckoutOrder(data.user_id, user?.id ?? null, hasGuestProof)
  ) {
    return unavailable();
  }

  const paymentStatus =
    typeof data.payment_status === "string" ? data.payment_status : null;
  const orderNumber =
    typeof data.order_number === "number" || typeof data.order_number === "string"
      ? String(data.order_number)
      : null;

  return {
    state: mapStoredPaymentStatus(paymentStatus),
    orderNumber,
  };
}
