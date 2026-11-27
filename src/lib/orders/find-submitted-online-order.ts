import { isDeepStrictEqual } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";

import { orderError } from "@/lib/i18n/localize-storefront-message";
import { assertCheckoutIdempotencyKey } from "./checkout-idempotency-key";
import { consolidateOrderItems, type CreateOrderInput } from "./validate-order";

// Match the existing create_checkout_order v1 fingerprint. PostgreSQL btrim()
// strips ordinary spaces; UUIDs in the stored item list use canonical case.
function trimmed(value: string | null | undefined) {
  return value?.replace(/^ +| +$/g, "") || null;
}

function expectedCheckoutFingerprint(order: CreateOrderInput, userId: string | null) {
  const items = consolidateOrderItems(order.items.map((item) => ({
    productId: item.productId.trim().toLowerCase(),
    quantity: item.quantity,
  }))).map(({ productId, quantity }) => ({ product_id: productId, quantity }));
  items.sort((left, right) => left.product_id.localeCompare(right.product_id, "en"));

  return {
    v: 1,
    customer_name: trimmed(order.customerName),
    customer_phone: trimmed(order.customerPhone),
    customer_email: trimmed(order.customerEmail),
    customer_address: order.fulfillmentMethod === "pickup" ? null : trimmed(order.customerAddress),
    customer_note: trimmed(order.customerNote),
    fulfillment_method: order.fulfillmentMethod,
    payment_method: order.paymentMethod,
    user_id: userId,
    items,
  };
}

export async function findExistingPayAtPickupOrder(
  supabase: SupabaseClient,
  order: CreateOrderInput,
  key: string,
  userId: string | null,
): Promise<{ orderId: string } | null> {
  if (order.paymentMethod !== "pay_at_pickup") {
    throw orderError("orderErrorPaymentMethodInvalid");
  }

  const { data, error } = await supabase.from("orders")
    .select("id, user_id, payment_method, idempotency_fingerprint")
    .eq("idempotency_key", assertCheckoutIdempotencyKey(key))
    .maybeSingle();
  if (error) throw orderError("orderErrorPaymentStartFailed");
  if (!data) return null;

  let fingerprint: unknown;
  try {
    fingerprint = JSON.parse(data.idempotency_fingerprint);
  } catch {
    throw orderError("orderErrorIdempotencyConflict");
  }

  if (
    typeof data.id !== "string" ||
    !data.id ||
    data.user_id !== userId ||
    data.payment_method !== "pay_at_pickup" ||
    !isDeepStrictEqual(fingerprint, expectedCheckoutFingerprint(order, userId))
  ) {
    throw orderError("orderErrorIdempotencyConflict");
  }

  return { orderId: data.id };
}

export async function findSubmittedOnlineOrder(
  supabase: SupabaseClient,
  order: CreateOrderInput,
  key: string,
  userId: string | null,
): Promise<{ orderId: string; state: "resume" | "status" | "released" | "closed" } | null> {
  if (order.paymentMethod !== "online") {
    throw orderError("orderErrorPaymentUnavailable");
  }
  const { data, error } = await supabase.from("orders")
    .select("id, user_id, payment_method, idempotency_fingerprint, status, payment_status, payment_provider, payment_provider_order_id")
    .eq("idempotency_key", assertCheckoutIdempotencyKey(key))
    .maybeSingle();
  if (error) throw orderError("orderErrorPaymentStartFailed");
  if (!data) return null;

  const expected = expectedCheckoutFingerprint(order, userId);
  let fingerprint: unknown;
  try {
    fingerprint = JSON.parse(data.idempotency_fingerprint);
  } catch {
    throw orderError("orderErrorIdempotencyConflict");
  }
  if (typeof data.id !== "string" || !data.id || data.user_id !== userId ||
      data.payment_method !== "online" || !isDeepStrictEqual(fingerprint, expected)) {
    throw orderError("orderErrorIdempotencyConflict");
  }
  const orderId = data.id;
  if (data.payment_status === "paid") {
    return { orderId, state: "status" };
  }
  if (data.status === "pending" && ["unpaid", "pending"].includes(data.payment_status)) {
    return { orderId, state: "resume" };
  }

  if (data.status === "cancelled" && data.payment_status === "unpaid" &&
      data.payment_provider_order_id === null && (!data.payment_provider || data.payment_provider === "bog")) {
    // Older installs may lack the dispatch marker. Only a confirmed false
    // on this still-cancelled, unlinked order permits a new checkout key.
    const { data: released, error: markerError } = await supabase.from("orders")
      .select("bog_create_order_attempted")
      .eq("id", orderId)
      .eq("status", "cancelled")
      .eq("payment_status", "unpaid")
      .is("payment_provider_order_id", null)
      .maybeSingle();
    if (!markerError && released?.bog_create_order_attempted === false) {
      return { orderId, state: "released" };
    }
  }
  return { orderId, state: "closed" };
}
