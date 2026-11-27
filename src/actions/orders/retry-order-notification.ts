"use server";

import { requireAdmin } from "@/lib/auth/require-admin";
import {
  listStoredOrderNotificationProblems,
  reopenStoredOrderNotification,
  type OrderNotificationEvent,
  type OrderNotificationProblem,
} from "@/lib/orders/order-notification";

const EVENTS = new Set<OrderNotificationEvent>([
  "order_received",
  "payment_confirmed",
  "admin_paid_order_notification",
  "contract_confirmed",
]);

function isEvent(value: string): value is OrderNotificationEvent {
  return EVENTS.has(value as OrderNotificationEvent);
}

export async function getOrderNotificationProblems(
  orderId: string,
): Promise<OrderNotificationProblem[]> {
  await requireAdmin();
  const id = orderId.trim();
  if (!id) return [];
  return listStoredOrderNotificationProblems(id);
}

export async function retryOrderNotification(
  orderId: string,
  eventType: string,
): Promise<{ success: true } | { success: false; error: "unauthorized" | "missing" }> {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return { success: false, error: "unauthorized" };
    }
    throw error;
  }
  const id = orderId.trim();
  if (!id || !isEvent(eventType)) return { success: false, error: "missing" };
  const sent = await reopenStoredOrderNotification(id, eventType);
  return sent ? { success: true } : { success: false, error: "missing" };
}
