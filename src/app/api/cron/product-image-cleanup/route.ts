import { NextResponse } from "next/server";
import { authorizeBogReconciliationRequest } from "@/lib/payments/bog/reconcile-schedule";
import { processProductCleanup } from "@/lib/products/product-image-storage-cleanup";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!authorizeBogReconciliationRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const client = createAdminClient();
    let processed = 0;
    for (let batch = 0; batch < 10; batch++) {
      const count = await processProductCleanup(client, null);
      processed += count;
      if (count < 100) break;
    }
    return NextResponse.json({ processed });
  } catch {
    return NextResponse.json({ error: "cleanup_pending" }, { status: 503 });
  }
}
