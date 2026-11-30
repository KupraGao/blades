import { createAdminClient } from "@/lib/supabase/admin";
import { createBogOrder, type BogCreateOrderInput } from "@/lib/payments/bog/create-order";
import { RECORD_PAYMENT_ATTEMPT_RPC } from "@/lib/orders/online-checkout";

// Operational backstop aligned with BOG Create Order ttl maximum (1440 min).
// Escalate releases inventory; it is not a 24-hour stock-hold policy.
export const PAYMENT_REVIEW_INTERVAL = "24 hours";
// BOG does not document how long an Idempotency-Key is retained.
// Automatic Create Order replay stays off until that retention is confirmed.
export const AUTOMATIC_CREATE_ORDER_REPLAY_ENABLED: boolean = false;
const REPLAY_LIMIT = 5;

type ReplayAttempt = {
  id: string;
  status: string;
  dispatchState: string;
  bogOrderId: string | null;
  bankRequest: string | null;
};

export function replayRecordOutcome(): "uncertain" {
  return "uncertain";
}

export function storedCreateOrderBodyMatchesAttempt(
  rawBody: string,
  attemptId: string,
): boolean {
  try {
    const parsed = JSON.parse(rawBody) as { external_order_id?: unknown };
    return parsed.external_order_id === attemptId;
  } catch {
    return false;
  }
}

export function decideReplay(attempt: ReplayAttempt): "post_stored_body" | "hold" {
  if (!AUTOMATIC_CREATE_ORDER_REPLAY_ENABLED) {
    return "hold";
  }

  if (attempt.bogOrderId) {
    return "hold";
  }

  if (attempt.dispatchState !== "attempted") {
    return "hold";
  }

  if (attempt.status !== "awaiting" && attempt.status !== "sending") {
    return "hold";
  }

  if (
    !attempt.bankRequest
    || !storedCreateOrderBodyMatchesAttempt(attempt.bankRequest, attempt.id)
  ) {
    return "hold";
  }

  return "post_stored_body";
}

function missingSchema(error: { code?: string | null; message?: string | null }): boolean {
  return error.code === "PGRST202"
    || error.code === "PGRST204"
    || error.code === "PGRST205"
    || error.code === "42P01"
    || error.code === "42703"
    || error.code === "42883";
}

async function recordUncertain(attemptId: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.rpc(RECORD_PAYMENT_ATTEMPT_RPC, {
    p_attempt_id: attemptId,
    p_outcome: replayRecordOutcome(),
    p_bog_order_id: null,
    p_redirect_url: null,
  });

  if (error) {
    console.error("Payment recovery record failed", { code: error.code ?? null });
  }
}

async function replayOne(attempt: ReplayAttempt): Promise<void> {
  if (decideReplay(attempt) !== "post_stored_body" || !attempt.bankRequest) {
    return;
  }

  const input: BogCreateOrderInput = {
    callback_url: "https://blades.ge/api/payments/bog/callback",
    external_order_id: attempt.id,
    idempotencyKey: attempt.id,
    capture: "automatic",
    purchase_units: {
      currency: "GEL",
      total_amount: 1,
      basket: [{ product_id: attempt.id, quantity: 1, unit_price: 1 }],
    },
  };

  try {
    const payment = await createBogOrder(input, {
      rawBody: attempt.bankRequest,
      replay: true,
    });

    const supabase = createAdminClient();
    const { error } = await supabase.rpc(RECORD_PAYMENT_ATTEMPT_RPC, {
      p_attempt_id: attempt.id,
      p_outcome: "accepted",
      p_bog_order_id: payment.orderId,
      p_redirect_url: payment.redirectUrl,
    });

    if (error) {
      console.error("Payment recovery accept failed", { code: error.code ?? null });
    }
  } catch {
    await recordUncertain(attempt.id);
  }
}

async function notifyReviews(): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const fromEmail = process.env.CONTACT_FROM_EMAIL?.trim() ?? "";
  const ownerEmail = process.env.ORDER_NOTIFICATION_OWNER_EMAIL?.trim() ?? "";

  if (!apiKey || !fromEmail || !ownerEmail) {
    return;
  }

  const supabase = createAdminClient();
  const pending = await supabase
    .from("payment_attempt_actions")
    .select("id, payment_attempt_id")
    .eq("action", "review_escalated")
    .is("notified_at", null)
    .order("created_at", { ascending: true })
    .limit(REPLAY_LIMIT);

  if (pending.error) {
    if (!missingSchema(pending.error)) {
      console.error("Payment review notice read failed", { code: pending.error.code ?? null });
    }
    return;
  }

  for (const row of pending.data ?? []) {
    if (typeof row.id !== "string" || typeof row.payment_attempt_id !== "string") {
      continue;
    }

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": row.id,
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [ownerEmail],
          subject: "Payment attempt needs review",
          text: `Payment attempt ${row.payment_attempt_id} is unresolved. The inventory reservation was released; keep the attempt for finance review.`,
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (!response.ok) {
        console.error("Payment review notice failed", { status: response.status });
        continue;
      }
    } catch {
      console.error("Payment review notice failed", { status: "network" });
      continue;
    }

    const saved = await supabase
      .from("payment_attempt_actions")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("notified_at", null);

    if (saved.error) {
      console.error("Payment review notice mark failed", { code: saved.error.code ?? null });
    }
  }
}

export async function runPaymentRecovery(): Promise<void> {
  const supabase = createAdminClient();
  const escalated = await supabase.rpc("escalate_unresolved_payment_attempts", {
    p_older_than: PAYMENT_REVIEW_INTERVAL,
  });

  if (escalated.error) {
    if (!missingSchema(escalated.error)) {
      console.error("Payment review escalation failed", { code: escalated.error.code ?? null });
    }
  } else {
    await notifyReviews();
  }

  if (!AUTOMATIC_CREATE_ORDER_REPLAY_ENABLED) {
    return;
  }

  const open = await supabase
    .from("payment_attempts")
    .select("id, status, dispatch_state, bog_order_id, bank_request")
    .eq("dispatch_state", "attempted")
    .in("status", ["awaiting", "sending"])
    .is("bog_order_id", null)
    .order("updated_at", { ascending: true })
    .limit(REPLAY_LIMIT);

  if (open.error) {
    if (!missingSchema(open.error)) {
      console.error("Payment recovery read failed", { code: open.error.code ?? null });
    }
    return;
  }

  for (const row of open.data ?? []) {
    if (typeof row.id !== "string") {
      continue;
    }

    await replayOne({
      id: row.id,
      status: typeof row.status === "string" ? row.status : "",
      dispatchState: typeof row.dispatch_state === "string" ? row.dispatch_state : "",
      bogOrderId: typeof row.bog_order_id === "string" ? row.bog_order_id : null,
      bankRequest: typeof row.bank_request === "string" ? row.bank_request : null,
    });
  }
}
