import { NextResponse } from "next/server";

import { deliverStoredOrderNotifications } from "@/lib/orders/order-notification";
import {
  authorizeBogReconciliationRequest,
  runBogPaymentReconciliation,
} from "@/lib/payments/bog/reconcile-schedule";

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
