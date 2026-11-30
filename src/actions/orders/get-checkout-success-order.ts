"use server";

import { verifyOrderAccessProof } from "@/lib/orders/order-access-proof";
import { loadOrderById } from "@/lib/orders/load-order-by-id";
import { mapOrderItemProductDisplay } from "@/lib/orders/map-order-item-product-display";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import {
  canReadCheckoutOrder,
  isCheckoutOrderId,
  isCheckoutPaymentInProgress,
} from "@/lib/orders/checkout-order-access";

// =================================================
// GET CHECKOUT SUCCESS ORDER
// =================================================
// Authorize the account owner or the holder of proof for an unclaimed order.
// =================================================

export type CheckoutSuccessOrder = {
  order_number: string | number | null;
  status: string;
  created_at: string | null;
  fulfillment_method: string | null;
  payment_method: string | null;
  payment_status: string | null;
  /** Present only for server-confirmed paid orders; matching key clear only. */
  idempotencyKey: string | null;
  contract_confirmed_at: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  customer_address: string | null;
  total_price: string | number;
  order_items: Array<{
    id: string;
    product_title: string;
    product_price: number;
    quantity: number;
    image_url: string | null;
    variant_widths: number[];
    product_href: string | null;
  }>;
};

function readPaidIdempotencyKey(
  paymentStatus: unknown,
  idempotencyKey: unknown,
): string | null {
  if (paymentStatus !== "paid" || typeof idempotencyKey !== "string") {
    return null;
  }
  const key = idempotencyKey.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
    ? key
    : null;
}

export async function getCheckoutSuccessOrder(id: string): Promise<{
  order: CheckoutSuccessOrder;
  isAuthenticated: boolean;
  isOwnedByCurrentUser: boolean;
  canClaim: boolean;
} | null> {
  if (typeof id !== "string" || !isCheckoutOrderId(id)) return null;

  const [user, hasGuestProof] = await Promise.all([
    getAuthUser(),
    verifyOrderAccessProof(id),
  ]);
  if (!user && !hasGuestProof) return null;

  const order = await loadOrderById(id);
  const sessionUserId = user?.id ?? null;
  if (!order || !canReadCheckoutOrder(order.user_id, sessionUserId, hasGuestProof)) {
    return null;
  }

  return {
    order: {
      order_number: order.order_number,
      status: order.status,
      created_at: order.created_at,
      fulfillment_method: order.fulfillment_method,
      payment_method:
        typeof order.payment_method === "string" ? order.payment_method : null,
      payment_status:
        typeof order.payment_status === "string" ? order.payment_status : null,
      idempotencyKey: readPaidIdempotencyKey(
        order.payment_status,
        order.idempotency_key,
      ),
      contract_confirmed_at:
        typeof order.contract_confirmed_at === "string" ? order.contract_confirmed_at : null,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      customer_email: order.customer_email,
      customer_address: order.customer_address,
      total_price: order.total_price,
      order_items: Array.isArray(order.order_items)
        ? order.order_items.map((item: unknown) => {
            const mapped = mapOrderItemProductDisplay(item);
            const rawId =
              item !== null && typeof item === "object" && "id" in item
                ? item.id
                : undefined;
            return { ...mapped, id: mapped.id ?? String(rawId ?? "") };
          })
        : [],
    },
    isAuthenticated: user !== null,
    isOwnedByCurrentUser: sessionUserId !== null && order.user_id === sessionUserId,
    canClaim: user !== null && order.user_id === null && !isCheckoutPaymentInProgress(order),
  };
}
