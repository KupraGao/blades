import assert from "node:assert/strict";
import test from "node:test";

import { readBankOrderDispatch } from "@/lib/payments/bog/bank-order-dispatch";
import {
  AUTOMATIC_CREATE_ORDER_REPLAY_ENABLED,
  decideReplay,
  replayRecordOutcome,
  storedCreateOrderBodyMatchesAttempt,
} from "@/lib/payments/bog/payment-recovery";

const attemptId = "00000000-0000-4000-8000-000000000010";

test("automatic create-order replay stays off and keeps the stored body", () => {
  const body = JSON.stringify({ external_order_id: attemptId, amount: "200" });
  const attempt = {
    id: attemptId,
    status: "awaiting",
    dispatchState: "attempted",
    bogOrderId: null,
    bankRequest: body,
  };

  assert.equal(AUTOMATIC_CREATE_ORDER_REPLAY_ENABLED, false);
  assert.equal(decideReplay(attempt), "hold");
  assert.equal(storedCreateOrderBodyMatchesAttempt(body, attemptId), true);
  assert.equal(replayRecordOutcome(), "uncertain");
  assert.notEqual(replayRecordOutcome(), "unsent");
  assert.equal(readBankOrderDispatch(new Error("http 400")), null);
});

test("a changed or missing body is not sent again", () => {
  const changed = JSON.stringify({ external_order_id: "other-attempt" });

  assert.equal(storedCreateOrderBodyMatchesAttempt(changed, attemptId), false);
  assert.equal(
    decideReplay({
      id: attemptId,
      status: "awaiting",
      dispatchState: "attempted",
      bogOrderId: null,
      bankRequest: changed,
    }),
    "hold",
  );
  assert.equal(
    decideReplay({
      id: attemptId,
      status: "awaiting",
      dispatchState: "attempted",
      bogOrderId: null,
      bankRequest: null,
    }),
    "hold",
  );
  assert.equal(
    decideReplay({
      id: attemptId,
      status: "needs_review",
      dispatchState: "attempted",
      bogOrderId: null,
      bankRequest: JSON.stringify({ external_order_id: attemptId }),
    }),
    "hold",
  );
});
