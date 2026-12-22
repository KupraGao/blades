import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ka } from "@/dictionaries/ka";
import { en } from "@/dictionaries/en";
import {
  deliverDueOrderNotifications,
  publishOrderNotifications,
  renderOrderNotification,
  reopenOrderNotification,
  type OrderNotificationEvent,
  type OrderNotificationRequest,
  type OrderNotificationStore,
  type StoredNotice,
} from "./order-notification";
import { CURRENT_TERMS_SNAPSHOT, termsSnapshotBody } from "./terms-version";
import { STORE_CONTACT } from "@/lib/storefront/contact";

const order = {
  id: "order-1",
  orderNumber: "10021",
  status: "pending",
  fulfillmentMethod: "delivery",
  paymentStatus: "paid",
  contractConfirmedAt: "2026-11-27T12:00:00.000Z" as string | null,
  total: "85",
  currency: "GEL",
  deliveryFee: "0",
  termsVersion: "2026-11-27" as string | null,
  termsAcceptedAt: "2026-11-27T10:00:00.000Z" as string | null,
  termsKa: "შენახული ქართული პირობა",
  termsEn: "Stored English terms",
  customerName: "ნინო",
  customerEmail: "customer@example.com",
  customerPhone: "555",
  customerAddress: "თბილისი",
  items: [{ title: "დანა", quantity: 2, unitPrice: "40" }],
};

const config = {
  ownerEmail: "owner@example.com",
  adminUrl: "https://blades.example/admin/orders/order-1",
};

function storeFor(current = order, results?: Array<boolean | "throw">) {
  const rows = new Map<OrderNotificationEvent, StoredNotice>();
  const sent: string[] = [];
  const deliveries = new Map<string, number>();
  let cursor = 0;
  let crashFinish = false;
  const store: OrderNotificationStore = {
    async load(orderId) {
      return orderId === current.id ? current : null;
    },
    async read(_orderId, eventType) {
      return rows.get(eventType) ?? null;
    },
    async insert(orderId, eventType) {
      if (rows.has(eventType)) return "exists";
      rows.set(eventType, {
        orderId,
        eventType,
        providerKey: `key-${eventType}`,
        to: null,
        subject: null,
        text: null,
        html: null,
        status: "pending",
        attemptCount: 0,
      });
      return "inserted";
    },
    async claim(row) {
      const currentRow = rows.get(row.eventType);
      if (
        !currentRow
        || currentRow.status === "sent"
        || currentRow.status === "exhausted"
        || currentRow.attemptCount !== row.attemptCount
      ) return null;
      const next = { ...currentRow, attemptCount: currentRow.attemptCount + 1, status: "pending" as const };
      rows.set(row.eventType, next);
      return next;
    },
    async savePayload(row, message) {
      const currentRow = rows.get(row.eventType);
      if (!currentRow || currentRow.attemptCount !== row.attemptCount || currentRow.text) return currentRow ?? null;
      const next = { ...currentRow, to: message.to, subject: message.subject, text: message.text, html: message.html };
      rows.set(row.eventType, next);
      return next;
    },
    async finish(row, sentOk) {
      if (crashFinish) {
        crashFinish = false;
        throw new Error("process stopped");
      }
      const currentRow = rows.get(row.eventType);
      if (!currentRow || currentRow.attemptCount !== row.attemptCount || currentRow.status === "sent") return;
      rows.set(row.eventType, {
        ...currentRow,
        status: sentOk ? "sent" : currentRow.attemptCount >= 8 ? "exhausted" : "failed",
      });
    },
    async send(message) {
      const result = results ? results[cursor] : true;
      cursor += 1;
      if (result === "throw" || result === undefined) throw new Error("provider down");
      const previous = deliveries.get(message.idempotencyKey) ?? 0;
      if (result && previous === 0) sent.push(message.to);
      if (result) deliveries.set(message.idempotencyKey, previous + 1);
      return result;
    },
    async due(limit) {
      return [...rows.values()]
        .filter((row) => (row.status === "pending" || row.status === "failed") && row.attemptCount < 8)
        .slice(0, limit);
    },
    async reopen(orderId, eventType) {
      const currentRow = rows.get(eventType);
      if (!currentRow || currentRow.orderId !== orderId) return null;
      if (currentRow.status !== "failed" && currentRow.status !== "exhausted") return null;
      const next = { ...currentRow, status: "pending" as const, attemptCount: 0 };
      rows.set(eventType, next);
      return next;
    },
    async problems(orderId) {
      return [...rows.values()].flatMap((row) => {
        if (row.orderId !== orderId) return [];
        if (row.status !== "failed" && row.status !== "exhausted") return [];
        return [{ eventType: row.eventType, status: row.status, attemptCount: row.attemptCount }];
      });
    },
  };
  return { store, rows, sent, deliveries, crash: () => { crashFinish = true; } };
}

test("customer and owner mail contain the saved order and only the stored terms", () => {
  const received = renderOrderNotification({ ...order, paymentStatus: "pending", contractConfirmedAt: null }, "order_received", config.ownerEmail, config.adminUrl);
  const paid = renderOrderNotification({ ...order, contractConfirmedAt: null }, "payment_confirmed", config.ownerEmail, config.adminUrl);
  const accepted = renderOrderNotification(order, "contract_confirmed", config.ownerEmail, config.adminUrl);
  const historical = renderOrderNotification({
    ...order,
    termsVersion: null,
    termsKa: null,
    termsEn: null,
  }, "contract_confirmed", config.ownerEmail, config.adminUrl);
  const owner = renderOrderNotification({ ...order, contractConfirmedAt: null }, "admin_paid_order_notification", config.ownerEmail, config.adminUrl);
  const missingOwner = renderOrderNotification(order, "admin_paid_order_notification", null, config.adminUrl);

  for (const message of [received, paid, accepted]) {
    assert.ok(message);
    assert.equal(message.to, "customer@example.com");
    assert.match(message.text, /10021/);
    assert.match(message.text, /დანა × 2 — 40 GEL/);
    assert.match(message.text, /85 GEL/);
    assert.match(message.text, /მიტანა/);
    assert.match(message.text, /Delivery/);
  }
  assert.match(accepted!.text, /შენახული ქართული პირობა/);
  assert.match(accepted!.text, /Stored English terms/);
  assert.equal(accepted!.text.includes(ka.termsWithdrawalBody), false);
  assert.equal(accepted!.text.includes(en.termsWithdrawalBody), false);
  assert.equal(historical!.text.includes(ka.termsScopeBody), false);
  assert.equal(historical!.text.includes("შენახული პირობების ვერსია ამ შეკვეთაზე არ არის"), true);
  assert.ok(accepted!.text.includes(STORE_CONTACT.traderName.ka));
  assert.ok(accepted!.text.includes(STORE_CONTACT.publicEmail));
  assert.doesNotMatch(accepted!.text, /საიდენტიფიკაციო კოდი|\b\d{11}\b/);
  assert.match(accepted!.html, /BLADES\.GE/);
  assert.ok(owner);
  assert.equal(owner.to, "owner@example.com");
  assert.match(owner.text, /10021/);
  assert.match(owner.text, /85 GEL/);
  assert.match(owner.text, /\/admin\/orders\/order-1/);
  assert.equal(owner.text.includes("555"), false);
  assert.equal(missingOwner, null);
});

test("each event sends once and a parallel or repeated call does not send again", async () => {
  const requests: OrderNotificationRequest[] = [
    { event: "order_received", insert: "always" },
    { event: "payment_confirmed", insert: "always" },
    { event: "admin_paid_order_notification", insert: "always" },
    { event: "contract_confirmed", insert: "always" },
  ];
  const unpaid = storeFor({ ...order, paymentStatus: "pending", contractConfirmedAt: null });
  await publishOrderNotifications(order.id, [requests[0]], unpaid.store, config);
  assert.deepEqual(unpaid.sent, ["customer@example.com"]);

  const paid = storeFor({ ...order, contractConfirmedAt: null });
  await Promise.all([
    publishOrderNotifications(order.id, requests.slice(1, 3), paid.store, config),
    publishOrderNotifications(order.id, requests.slice(1, 3), paid.store, config),
  ]);
  assert.deepEqual(paid.sent, ["customer@example.com", "owner@example.com"]);
  assert.equal(paid.deliveries.get("key-payment_confirmed"), 1);
  assert.equal(paid.deliveries.get("key-admin_paid_order_notification"), 1);

  const accepted = storeFor(order);
  await publishOrderNotifications(order.id, [requests[3]], accepted.store, config);
  await publishOrderNotifications(order.id, [requests[3]], accepted.store, config);
  assert.deepEqual(accepted.sent, ["customer@example.com"]);
});

test("a provider failure stays retryable and eight failures remain visible", async () => {
  const failing = storeFor({ ...order, contractConfirmedAt: null }, Array(8).fill(false));
  const request: OrderNotificationRequest[] = [{ event: "payment_confirmed", insert: "always" }];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await publishOrderNotifications(order.id, request, failing.store, config);
  }
  assert.equal(failing.rows.get("payment_confirmed")?.status, "exhausted");
  assert.deepEqual(await failing.store.problems(order.id), [
    { eventType: "payment_confirmed", status: "exhausted", attemptCount: 8 },
  ]);
  await publishOrderNotifications(order.id, request, failing.store, config);
  assert.deepEqual(failing.sent, []);

  const retry = storeFor({ ...order, contractConfirmedAt: null }, [true]);
  retry.rows.set("payment_confirmed", {
    ...failing.rows.get("payment_confirmed")!,
    status: "exhausted",
  });
  assert.equal(await reopenOrderNotification(order.id, "payment_confirmed", retry.store, config), true);
  assert.equal(retry.rows.get("payment_confirmed")?.status, "sent");
  assert.equal(retry.deliveries.get("key-payment_confirmed"), 1);
});

test("the daily retry sends a saved failure without another customer action", async () => {
  const pending = storeFor({ ...order, contractConfirmedAt: null });
  pending.rows.set("payment_confirmed", {
    orderId: order.id,
    eventType: "payment_confirmed",
    providerKey: "key-payment_confirmed",
    to: "customer@example.com",
    subject: "saved",
    text: "saved body",
    html: "<p>saved body</p>",
    status: "failed",
    attemptCount: 2,
  });
  await deliverDueOrderNotifications(pending.store, config);
  assert.deepEqual(pending.sent, ["customer@example.com"]);
  assert.equal(pending.rows.get("payment_confirmed")?.status, "sent");
});

test("a crash after provider acceptance retries the same key once", async () => {
  const crashed = storeFor(order);
  crashed.crash();
  await publishOrderNotifications(order.id, [{ event: "order_received", insert: "always" }], crashed.store, config);
  assert.equal(crashed.rows.get("order_received")?.status, "pending");
  assert.equal(crashed.deliveries.get("key-order_received"), 1);
  await deliverDueOrderNotifications(crashed.store, config);
  assert.equal(crashed.deliveries.get("key-order_received"), 2);
  assert.deepEqual(crashed.sent, ["customer@example.com"]);
  assert.equal(crashed.rows.get("order_received")?.status, "sent");
  assert.equal(crashed.rows.get("order_received")?.text?.includes("10021"), true);
});

test("replay and an unaccepted contract do not create a new message", async () => {
  const historical = storeFor({ ...order, termsVersion: null, contractConfirmedAt: null });
  await publishOrderNotifications(order.id, [
    { event: "payment_confirmed", insert: "new_order_replay" },
    { event: "admin_paid_order_notification", insert: "new_order_replay" },
  ], historical.store, config);
  assert.deepEqual(historical.sent, []);

  const recoverable = storeFor({ ...order, contractConfirmedAt: null });
  await publishOrderNotifications(order.id, [
    { event: "payment_confirmed", insert: "new_order_replay" },
  ], recoverable.store, config);
  await publishOrderNotifications(order.id, [
    { event: "payment_confirmed", insert: "new_order_replay" },
  ], recoverable.store, config);
  assert.deepEqual(recoverable.sent, ["customer@example.com"]);

  const unaccepted = storeFor({ ...order, contractConfirmedAt: null });
  await publishOrderNotifications(order.id, [{ event: "contract_confirmed", insert: "always" }], unaccepted.store, config);
  assert.deepEqual(unaccepted.sent, []);
});

test("notification wiring, cron retry, and the two migrations stay compatible", () => {
  const events = readFileSync(new URL("./order-communication-events.ts", import.meta.url), "utf8");
  const confirm = readFileSync(new URL("../../actions/orders/confirm-order-contract.ts", import.meta.url), "utf8");
  const created = readFileSync(new URL("../../actions/orders/create-order.ts", import.meta.url), "utf8");
  const retry = readFileSync(new URL("../../actions/orders/retry-order-notification.ts", import.meta.url), "utf8");
  const route = readFileSync(new URL("../../app/api/cron/bog-payments/route.ts", import.meta.url), "utf8");
  const outbox = readFileSync(new URL("../../../docs/sql/add-order-notification-outbox.sql", import.meta.url), "utf8");
  const snapshot = readFileSync(new URL("../../../docs/sql/add-checkout-contract-snapshot.sql", import.meta.url), "utf8");
  const currentTerms = readFileSync(
    new URL(`../../../docs/sql/add-terms-version-${CURRENT_TERMS_SNAPSHOT.version}.sql`, import.meta.url),
    "utf8",
  );
  const confirmBody = confirm.slice(confirm.indexOf("export async function confirmOrderContract"));

  assert.equal(events.includes("resend"), false);
  assert.equal(events.includes("fetch("), false);
  assert.ok(confirmBody.indexOf("Unauthorized") < confirmBody.indexOf("publishStoredOrderNotifications"));
  assert.ok(retry.indexOf("requireAdmin") < retry.indexOf("reopenStoredOrderNotification"));
  assert.equal(created.includes(".from("), false);
  assert.match(route, /deliverStoredOrderNotifications/);
  assert.match(route, /CRON_SECRET/);
  assert.doesNotMatch(route, /export async function POST/);
  assert.match(outbox, /UNIQUE \(order_id, event_type, channel\)/);
  assert.match(outbox, /AFTER INSERT OR UPDATE ON public\.orders/);
  assert.match(outbox, /OLD\.payment_status IS DISTINCT FROM 'paid'/);
  assert.match(outbox, /to_jsonb\(NEW\)/);
  assert.doesNotMatch(outbox, /NEW\.contract_confirmed_at/);
  assert.match(outbox, /'exhausted'/);
  assert.match(outbox, /provider_key uuid NOT NULL/);
  assert.match(outbox, /REVOKE ALL ON TABLE public\.order_notification_outbox FROM anon, authenticated/);
  assert.equal(outbox.includes("create_checkout_order"), false);
  assert.equal(snapshot.includes("order_notification_outbox"), false);
  assert.equal(snapshot.includes("UPDATE public.orders"), false);
  assert.equal(snapshot.includes("2026-11-27"), true);
  assert.equal(currentTerms.includes(termsSnapshotBody("ka")), true);
  assert.equal(currentTerms.includes(termsSnapshotBody("en")), true);
  for (const section of Object.values(CURRENT_TERMS_SNAPSHOT.ka)) {
    assert.equal(currentTerms.includes(section), true);
    assert.equal(snapshot.includes(section), false);
  }
  for (const section of Object.values(CURRENT_TERMS_SNAPSHOT.en)) {
    assert.equal(currentTerms.includes(section), true);
    assert.equal(snapshot.includes(section), false);
  }
});
