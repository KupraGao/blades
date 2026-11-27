"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  canTransitionOrderStatus,
  isOrderStatus,
} from "@/lib/orders/order-status";
import { updateOrderStatusRecord } from "@/lib/orders/update-order-status-record";
import { assessOnlineFulfillment } from "@/lib/payments/bog/payment-lifecycle";

// =================================================
// UPDATE ORDER STATUS
// =================================================

export type UpdateOrderStatusResult =
  | {
      success: true;
      status: string;
    }
  | {
      success: false;
      error: string;
    };

export async function updateOrderStatus(
  orderId: string,
  targetStatus: string,
): Promise<UpdateOrderStatusResult> {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return {
        success: false,
        error: "Unauthorized.",
      };
    }

    throw error;
  }

  // =================================================
  // INPUT VALIDATION
  // =================================================

  if (!orderId || !orderId.trim()) {
    return {
      success: false,
      error: "Order ID is required.",
    };
  }

  if (!isOrderStatus(targetStatus)) {
    return {
      success: false,
      error: "Invalid order status.",
    };
  }

  // =================================================
  // SUPABASE
  // =================================================

  const supabase = createAdminClient();

  // =================================================
  // LOAD AUTHORITATIVE CURRENT STATUS
  // =================================================

  const loaded = await supabase
    .from("orders")
    .select("id, status, fulfillment_method, payment_method, payment_status, terms_version, contract_confirmed_at")
    .eq("id", orderId.trim())
    .maybeSingle();
  const loadedMessage = String(loaded.error?.message ?? "");
  const fallback = loaded.error && (loadedMessage.includes("terms_version") || loadedMessage.includes("contract_confirmed_at"))
    ? await supabase
      .from("orders")
      .select("id, status, fulfillment_method, payment_method, payment_status")
      .eq("id", orderId.trim())
      .maybeSingle()
    : loaded;
  const { data: order, error } = fallback;

  if (error) {
    console.error("=== SUPABASE ORDER STATUS LOAD ERROR ===");
    console.error("CODE:", error.code);
    console.error("MESSAGE:", error.message);
    console.error("DETAILS:", error.details);
    console.error("HINT:", error.hint);

    return {
      success: false,
      error: "Unable to load order status.",
    };
  }

  if (!order) {
    return {
      success: false,
      error: "Order not found.",
    };
  }

  const currentStatus = String(order.status ?? "");
  const fulfillmentMethod = String(order.fulfillment_method ?? "");

  // =================================================
  // TRANSITION VALIDATION (fulfillment-aware)
  // =================================================

  if (
    !canTransitionOrderStatus(
      currentStatus,
      targetStatus,
      fulfillmentMethod,
    )
  ) {
    return {
      success: false,
      error: "This status transition is not allowed.",
    };
  }

  const fulfillmentDecision = assessOnlineFulfillment({
    paymentMethod:
      typeof order.payment_method === "string" ? order.payment_method : null,
    paymentStatus:
      typeof order.payment_status === "string" ? order.payment_status : null,
    nextStatus: targetStatus,
    termsVersion:
      "terms_version" in order && typeof order.terms_version === "string"
        ? order.terms_version
        : null,
    contractConfirmedAt:
      "contract_confirmed_at" in order && typeof order.contract_confirmed_at === "string"
        ? order.contract_confirmed_at
        : null,
  });
  if (fulfillmentDecision === "blocked_unpaid") {
    return {
      success: false,
      error: "Unpaid online orders cannot be fulfilled.",
    };
  }
  if (fulfillmentDecision === "blocked_contract") {
    return {
      success: false,
      error: "This order cannot be fulfilled before the contract is accepted.",
    };
  }

  // =================================================
  // CONDITIONAL UPDATE
  // =================================================

  try {
    const updated = await updateOrderStatusRecord(supabase, {
      orderId: order.id,
      expectedStatus: currentStatus,
      nextStatus: targetStatus,
    });

    if (!updated) {
      return {
        success: false,
        error: "Order status changed. Refresh and try again.",
      };
    }

    // =================================================
    // CACHE
    // =================================================

    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${order.id}`);

    return {
      success: true,
      status: updated.status,
    };
  } catch (error) {
    console.error("Failed to update order status:", error);

    return {
      success: false,
      error:
        error instanceof Error && error.message.trim()
          ? error.message
          : "Unable to update order status.",
    };
  }
}
