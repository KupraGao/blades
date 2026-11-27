import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { deriveOrderCommunicationEvents } from "./order-communication-events";
import { CURRENT_TERMS_SNAPSHOT, CURRENT_TERMS_VERSION } from "./terms-version";

const base = {
  orderId: "order-1",
  status: "pending",
  fulfillmentMethod: "delivery",
  paymentStatus: "unpaid",
  contractConfirmedAt: null,
};

function types(state: Partial<Parameters<typeof deriveOrderCommunicationEvents>[0]>) {
  return deriveOrderCommunicationEvents({ ...base, ...state }).map((event) => event.type);
}

test("communication events follow confirmed server states and do not send", () => {
  assert.deepEqual(types({}), ["order_received"]);
  assert.deepEqual(types({ paymentStatus: "paid" }), [
    "order_received",
    "payment_confirmed",
    "admin_paid_order_notification",
  ]);
  assert.deepEqual(types({
    paymentStatus: "paid",
    contractConfirmedAt: "2026-11-27T12:00:00.000Z",
  }), ["order_received", "payment_confirmed", "contract_confirmed"]);
  assert.ok(types({
    status: "ready_for_pickup",
    fulfillmentMethod: "pickup",
  }).includes("ready_for_pickup"));
  assert.ok(types({ status: "shipped", fulfillmentMethod: "delivery" }).includes("dispatched"));
  assert.ok(types({ status: "cancelled" }).includes("order_cancelled"));
  assert.ok(types({ paymentStatus: "refunded" }).includes("refund_confirmed"));
  assert.equal(types({ paymentStatus: "refund_pending" }).includes("refund_confirmed"), false);

  const source = readFileSync(new URL("./order-communication-events.ts", import.meta.url), "utf8");
  assert.equal(source.includes("resend"), false);
  assert.equal(source.includes("fetch("), false);
});

test("the prepared checkout migration keeps replay and blocks a new pay at pickup order", () => {
  const sql = readFileSync(
    new URL("../../../docs/sql/add-checkout-contract-snapshot.sql", import.meta.url),
    "utf8",
  );
  const replayAt = sql.indexOf("existing_order.idempotency_fingerprint");
  const rejectPickupAt = sql.indexOf("p_payment_method = 'pay_at_pickup'");
  const emailAt = sql.indexOf("checkout:email_required");
  const priceAt = sql.indexOf("checkout:price_changed");
  const stockAt = sql.indexOf("SET stock = product.stock - requested.quantity");
  assert.ok(replayAt >= 0 && rejectPickupAt > replayAt);
  assert.ok(emailAt > replayAt && priceAt > emailAt && stockAt > priceAt);
  assert.equal(sql.includes(CURRENT_TERMS_VERSION), true);
  assert.equal(sql.includes("კატალოგი ოფერტზე მოწვევაა"), true);
  assert.equal(CURRENT_TERMS_SNAPSHOT.ka.payment.includes("კატალოგი ოფერტზე მოწვევაა"), true);
  assert.equal(sql.includes("UPDATE public.orders"), false);
});
