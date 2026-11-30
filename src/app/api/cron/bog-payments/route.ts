import { NextResponse } from "next/server";

import { deliverStoredOrderNotifications } from "@/lib/orders/order-notification";
import { releaseExpiredCheckoutHolds } from "@/lib/orders/checkout-selection-hold";
import { runPaymentRecovery } from "@/lib/payments/bog/payment-recovery";
import {
  authorizeBogReconciliationRequest,
  runBogPaymentReconciliation,
} from "@/lib/payments/bog/reconcile-schedule";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  if (
    !authorizeBogReconciliationRequest(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Opportunistic only. Prepared holds also expire on ensure/begin/claim.
  try {
    await releaseExpiredCheckoutHolds(createAdminClient());
  } catch {
    console.error("Expired checkout hold release failed", {
      code: "hold_release_failed",
    });
  }

  try {
    await runPaymentRecovery();
  } catch {
    console.error("Payment recovery failed", { code: "recovery_failed" });
  }

  // Hobby cron runs at most once per day. This route keeps that schedule and
  // also retries notification rows. Mail failure does not change the payment result.
  let summary: Awaited<ReturnType<typeof runBogPaymentReconciliation>> | null = null;
  try {
    summary = await runBogPaymentReconciliation();
  } catch {
    summary = null;
  }

  try {
    await deliverStoredOrderNotifications();
  } catch {
    console.error("Order notification retry failed", { code: "retry_failed" });
  }

  if (!summary) {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  return NextResponse.json(summary);
}
