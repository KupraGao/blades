import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  buildContractConfirmationNotice,
  buildOrderReceivedNotice,
  decideContractAcceptance,
  orderContractCopyKey,
  orderPaymentCopyKey,
  presentOrderLifecycle,
} from "./order-contract-lifecycle";

const received = {
  orderId: "order-1",
  orderNumber: 10005,
  itemTotal: "90",
  fulfillmentMethod: "pickup" as const,
  paymentMethod: "pay_at_pickup" as const,
  customerName: "Buyer",
  customerPhone: "555000111",
  customerEmail: "",
  items: [{ title: "Knife", quantity: 1, unitPrice: "90" }],
};

test("order receipt stays separate from payment and contract confirmation", () => {
  const online = presentOrderLifecycle({
    paymentMethod: "online",
    paymentStatus: "unpaid",
  });
  assert.equal(online.orderReceived, true);
  assert.equal(online.payment, "unpaid_online");
  assert.equal(online.contractConfirmationIssued, false);
  assert.equal(orderPaymentCopyKey(online), "orderPaymentUnpaidOnline");

  assert.equal(
    presentOrderLifecycle({ paymentMethod: "online", paymentStatus: "pending" }).payment,
    "pending",
  );
  assert.equal(
    presentOrderLifecycle({ paymentMethod: "online", paymentStatus: "paid" }).payment,
    "paid",
  );
  assert.equal(
    presentOrderLifecycle({
      paymentMethod: "pay_at_pickup",
      paymentStatus: "unpaid",
    }).payment,
    "pay_at_pickup",
  );
  assert.equal(
    presentOrderLifecycle({ paymentMethod: "pay_at_pickup", paymentStatus: "paid" })
      .contractConfirmationIssued,
    false,
  );
  const accepted = presentOrderLifecycle({
    paymentMethod: "online",
    paymentStatus: "paid",
    contractConfirmedAt: "2026-11-27T12:00:00.000Z",
  });
  assert.equal(accepted.contract, "accepted");
  assert.equal(orderContractCopyKey(accepted), "orderContractAccepted");
  assert.equal(decideContractAcceptance({
    paymentStatus: "paid",
    status: "pending",
    contractConfirmedAt: null,
  }).action, "accept");
  assert.equal(decideContractAcceptance({
    paymentStatus: "paid",
    status: "pending",
    contractConfirmedAt: "2026-11-27T12:00:00.000Z",
  }).action, "already_accepted");
  assert.equal(decideContractAcceptance({
    paymentStatus: "unpaid",
    status: "pending",
    contractConfirmedAt: null,
  }).action, "refuse");
  assert.equal(decideContractAcceptance({
    paymentStatus: "paid",
    status: "cancelled",
    contractConfirmedAt: null,
  }).action, "refuse");
});

test("order received notice is data only and contract confirmation is not ready", () => {
  const notice = buildOrderReceivedNotice(received);
  assert.equal(notice?.type, "order_received");
  assert.equal(notice?.currency, "GEL");
  assert.equal(notice?.deliveryCharge, "0");
  assert.equal(notice?.customer.email, null);
  assert.equal(notice?.customer.address, null);
  assert.equal(notice?.termsVersion, null);

  const waiting = buildContractConfirmationNotice({
    orderId: "order-1",
    paymentStatus: "paid",
    contractConfirmedAt: null,
  });
  assert.equal(waiting.ready, false);
  if (!waiting.ready) assert.equal(waiting.reason, "awaiting_admin_acceptance");
  const confirmation = buildContractConfirmationNotice({
    orderId: "order-1",
    paymentStatus: "paid",
    contractConfirmedAt: "2026-11-27T12:00:00.000Z",
  });
  assert.equal(confirmation.ready, true);
  assert.equal(buildOrderReceivedNotice({ ...received, items: [] }), null);
});

test("success and account surfaces do not claim a confirmed contract", () => {
  const success = readFileSync(
    new URL("../../components/checkout/CheckoutSuccessContent.tsx", import.meta.url),
    "utf8",
  );
  const details = readFileSync(
    new URL("../../components/account/CustomerOrderDetails.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(success.includes("orderConfirmed"), false);
  assert.equal(success.includes("presentOrderLifecycle"), true);
  assert.equal(success.includes("orderContractCopyKey"), true);
  assert.equal(details.includes("orderContractCopyKey"), true);
  assert.equal(details.includes("payment_status"), true);
});
