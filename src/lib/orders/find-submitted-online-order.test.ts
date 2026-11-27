import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import {
  findExistingPayAtPickupOrder,
  findSubmittedOnlineOrder,
} from "./find-submitted-online-order";
import { createCheckoutOrderRecord } from "./create-checkout-order-record";
import { quoteCheckout } from "./quote-checkout";
import { canonicalCheckoutIdempotencyIdentity, hasSubmittedDeliverySelection } from "./checkout-idempotency-key";
import { resolveCheckoutPaymentNavigation } from "./checkout-payment-navigation";
import type { CreateOrderInput } from "./validate-order";

const key = "00000000-0000-4000-8000-000000000001";
const productId = "aaaa0000-0000-4000-8000-000000000002";
const orderId = "00000000-0000-4000-8000-000000000003";
const owner = "00000000-0000-4000-8000-000000000004";
const order: CreateOrderInput = {
  customerName: " Test Buyer ", customerPhone: "000000000", customerEmail: "buyer@example.test",
  customerAddress: null, fulfillmentMethod: "pickup", paymentMethod: "online",
  items: [{ productId, quantity: 1 }],
};

test("a lost response for the last unit resumes only the matching committed order", async () => {
  let stock = 1;
  let reservations = 0;
  let visible = true;
  let ownerOnRow: string | null = null;
  let submittedOwner: string | null = null;
  let status = "pending";
  let paymentStatus = "unpaid";
  let dispatched: boolean | null = false;
  let linked: string | null = null;
  // The v1 fingerprint already stored by create_checkout_order in PostgreSQL.
  const fingerprint = () => JSON.stringify({
    items: [{ quantity: 1, product_id: productId }], user_id: submittedOwner, v: 1,
    payment_method: "online", fulfillment_method: "pickup", customer_name: "Test Buyer",
    customer_phone: "000000000", customer_email: "buyer@example.test", customer_address: null,
    customer_note: null,
  });
  const db = createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/rpc/create_checkout_order")) {
        assert.equal(init?.method, "POST");
        const args = JSON.parse(String(init?.body));
        assert.equal(args.p_idempotency_key, key);
        assert.equal(stock, 1);
        stock -= 1;
        reservations += 1;
        return Response.json({ success: true, order_id: orderId });
      }
      assert.equal(init?.method, "GET");
      assert.equal(url.pathname, "/rest/v1/orders");
      if (url.searchParams.get("select") === "bog_create_order_attempted") {
        assert.equal(url.searchParams.get("id"), "eq." + orderId);
        assert.equal(url.searchParams.get("status"), "eq.cancelled");
        assert.equal(url.searchParams.get("payment_status"), "eq.unpaid");
        assert.equal(url.searchParams.get("payment_provider_order_id"), "is.null");
        if (dispatched === null) return Response.json({ code: "42703" }, { status: 400 });
        return Response.json([{ bog_create_order_attempted: dispatched }]);
      }
      assert.equal(url.searchParams.get("idempotency_key"), "eq." + key);
      return Response.json(visible ? [{
        id: orderId, user_id: ownerOnRow, payment_method: "online", idempotency_fingerprint: fingerprint(),
        status, payment_status: paymentStatus, payment_provider_order_id: linked, payment_provider: null,
      }] : []);
    } },
  });

  const quote = () => quoteCheckout([{
    id: productId, title: "Test item", price: "160", salePrice: null, stock,
  }], order.items);
  assert.equal(quote().ok, true);
  await createCheckoutOrderRecord(db, { ...order, idempotencyKey: key, userId: null });
  const current = quote();
  assert.ok(!current.ok);
  assert.equal(current.error.code, "insufficient_stock");
  const sameOrder = { ...order, items: [{ productId: productId.toUpperCase(), quantity: 1 }] };
  assert.deepEqual(await findSubmittedOnlineOrder(db, sameOrder, key, null), { orderId, state: "resume" });
  for (const changed of [
    { ...order, customerPhone: "111111111" },
    { ...order, customerNote: "changed" },
    { ...order, items: [{ productId, quantity: 2 }] },
  ]) {
    await assert.rejects(findSubmittedOnlineOrder(db, changed, key, null), /orderErrorIdempotencyConflict/);
  }
  await assert.rejects(findSubmittedOnlineOrder(db, order, key, owner), /orderErrorIdempotencyConflict/);
  ownerOnRow = owner; // A guest order was claimed after the original checkout.
  await assert.rejects(findSubmittedOnlineOrder(db, order, key, null), /orderErrorIdempotencyConflict/);
  submittedOwner = owner;
  status = "completed";
  paymentStatus = "paid";
  assert.deepEqual(await findSubmittedOnlineOrder(db, order, key, owner), { orderId, state: "status" });
  assert.deepEqual(resolveCheckoutPaymentNavigation({ paymentMethod: "online", showPaymentStatus: true }),
    { type: "status" });
  ownerOnRow = submittedOwner = null;
  assert.deepEqual(await findSubmittedOnlineOrder(db, order, key, null), { orderId, state: "status" });
  status = "cancelled";
  paymentStatus = "unpaid";
  assert.deepEqual(await findSubmittedOnlineOrder(db, order, key, null), { orderId, state: "released" });
  for (dispatched of [true, null]) {
    assert.deepEqual(await findSubmittedOnlineOrder(db, order, key, null), { orderId, state: "closed" });
  }
  dispatched = false;
  linked = "fixture-provider-id";
  assert.deepEqual(await findSubmittedOnlineOrder(db, order, key, null), { orderId, state: "closed" });
  visible = false;
  assert.equal(await findSubmittedOnlineOrder(db, order, key, null), null);
  await assert.rejects(findSubmittedOnlineOrder(db, { ...order, paymentMethod: "pay_at_pickup" }, key, null),
    /orderErrorPaymentUnavailable/);
  assert.equal(reservations, 1);
  assert.equal(stock, 0);
});

test("a historical pay at pickup order is read without a new reservation", async () => {
  let reservations = 0;
  const pickup = { ...order, paymentMethod: "pay_at_pickup" as const, customerEmail: "" };
  const fingerprint = JSON.stringify({
    items: [{ quantity: 1, product_id: productId }], user_id: null, v: 1,
    payment_method: "pay_at_pickup", fulfillment_method: "pickup", customer_name: "Test Buyer",
    customer_phone: "000000000", customer_email: null, customer_address: null, customer_note: null,
  });
  const db = createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/rpc/create_checkout_order")) {
        reservations += 1;
        return Response.json({ success: true, order_id: orderId });
      }
      assert.equal(init?.method, "GET");
      assert.equal(url.searchParams.get("idempotency_key"), "eq." + key);
      return Response.json([{
        id: orderId, user_id: null, payment_method: "pay_at_pickup",
        idempotency_fingerprint: fingerprint,
      }]);
    } },
  });

  assert.deepEqual(await findExistingPayAtPickupOrder(db, pickup, key, null), { orderId });
  assert.deepEqual(await findExistingPayAtPickupOrder(db, pickup, key, null), { orderId });
  await assert.rejects(
    findExistingPayAtPickupOrder(db, { ...pickup, customerPhone: "111111111" }, key, null),
    /orderErrorIdempotencyConflict/,
  );
  assert.equal(reservations, 0);
});

test("the saved delivery cart can select its original method before re-entering customer details", () => {
  const identity = canonicalCheckoutIdempotencyIdentity({
    ...order, fulfillmentMethod: "delivery", customerEmail: "buyer@example.test", customerAddress: "Test street",
  });
  const attempt = { v: 1 as const, key, identity };
  assert.equal(hasSubmittedDeliverySelection(attempt, order.items), true);
  assert.equal(hasSubmittedDeliverySelection(attempt, [{ productId, quantity: 2 }]), false);
  assert.equal(hasSubmittedDeliverySelection(null, order.items), false);
});
