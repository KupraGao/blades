"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/require-admin";
import { decideContractAcceptance } from "@/lib/orders/order-contract-lifecycle";
import { publishStoredOrderNotifications } from "@/lib/orders/order-notification";

const CONTRACT_NOTIFICATIONS = [
  { event: "contract_confirmed", insert: "always" },
  { event: "order_received", insert: "never" },
  { event: "payment_confirmed", insert: "never" },
  { event: "admin_paid_order_notification", insert: "never" },
] as const;
import { createAdminClient } from "@/lib/supabase/admin";

export type ConfirmOrderContractResult =
  | { success: true; confirmedAt: string; alreadyAccepted: boolean }
  | { success: false; error: "unauthorized" | "not_paid" | "cancelled" | "missing" | "unavailable" };

function columnMissing(message: string | undefined): boolean {
  return typeof message === "string" && message.includes("contract_confirmed_at");
}

export async function confirmOrderContract(
  orderId: string,
): Promise<ConfirmOrderContractResult> {
  let admin: { id: string };
  try {
    admin = await requireAdmin();
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return { success: false, error: "unauthorized" };
    }
    throw error;
  }

  const id = typeof orderId === "string" ? orderId.trim() : "";
  if (!id) return { success: false, error: "missing" };

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id, status, payment_status, contract_confirmed_at")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    if (columnMissing(error.message)) return { success: false, error: "unavailable" };
    return { success: false, error: "missing" };
  }
  if (!data) return { success: false, error: "missing" };

  const decision = decideContractAcceptance({
    paymentStatus: data.payment_status,
    status: data.status,
    contractConfirmedAt: data.contract_confirmed_at,
  });
  if (decision.action === "already_accepted") {
    await publishStoredOrderNotifications(id, CONTRACT_NOTIFICATIONS);
    return { success: true, confirmedAt: decision.confirmedAt, alreadyAccepted: true };
  }
  if (decision.action === "refuse") {
    return { success: false, error: decision.reason };
  }

  const confirmedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("orders")
    .update({
      contract_confirmed_at: confirmedAt,
      contract_confirmed_by: admin.id,
    })
    .eq("id", id)
    .eq("payment_status", "paid")
    .neq("status", "cancelled")
    .is("contract_confirmed_at", null)
    .select("contract_confirmed_at")
    .maybeSingle();

  if (updateError) {
    if (columnMissing(updateError.message)) return { success: false, error: "unavailable" };
    return { success: false, error: "missing" };
  }

  if (!updated?.contract_confirmed_at) {
    const { data: current } = await supabase
      .from("orders")
      .select("status, payment_status, contract_confirmed_at")
      .eq("id", id)
      .maybeSingle();
    const again = decideContractAcceptance({
      paymentStatus: current?.payment_status,
      status: current?.status,
      contractConfirmedAt: current?.contract_confirmed_at,
    });
    if (again.action === "already_accepted") {
      await publishStoredOrderNotifications(id, CONTRACT_NOTIFICATIONS);
      return { success: true, confirmedAt: again.confirmedAt, alreadyAccepted: true };
    }
    return { success: false, error: again.action === "refuse" ? again.reason : "missing" };
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/account");
  await publishStoredOrderNotifications(id, CONTRACT_NOTIFICATIONS);
  return {
    success: true,
    confirmedAt: String(updated.contract_confirmed_at),
    alreadyAccepted: false,
  };
}
