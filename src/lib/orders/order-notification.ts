import { createAdminClient } from "@/lib/supabase/admin";
import { ka } from "@/dictionaries/ka";
import { en } from "@/dictionaries/en";
import { deriveOrderCommunicationEvents } from "@/lib/orders/order-communication-events";
import { STORE_CONTACT } from "@/lib/storefront/contact";

export const ORDER_NOTIFICATION_CHANNEL = "email";
const MAX_ATTEMPTS = 8;
const SENT_EVENTS = [
  "order_received",
  "payment_confirmed",
  "admin_paid_order_notification",
  "contract_confirmed",
] as const;

export type OrderNotificationEvent = (typeof SENT_EVENTS)[number];

type NoticeItem = { title: string; quantity: number; unitPrice: string };
type NoticeOrder = {
  id: string;
  orderNumber: string;
  status: string | null;
  fulfillmentMethod: string | null;
  paymentStatus: string | null;
  contractConfirmedAt: string | null;
  total: string;
  currency: string | null;
  deliveryFee: string | null;
  termsVersion: string | null;
  termsAcceptedAt: string | null;
  termsKa: string | null;
  termsEn: string | null;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  customerAddress: string | null;
  items: NoticeItem[];
};

export type OrderNotificationMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type OrderNotificationStatus = "pending" | "sent" | "failed" | "exhausted";

export type StoredNotice = {
  orderId: string;
  eventType: OrderNotificationEvent;
  providerKey: string;
  to: string | null;
  subject: string | null;
  text: string | null;
  html: string | null;
  status: OrderNotificationStatus;
  attemptCount: number;
  errorCode?: string | null;
  createdAt?: string | null;
};

export type OrderNotificationProblem = {
  eventType: OrderNotificationEvent;
  status: "failed" | "exhausted";
  attemptCount: number;
};

export type OrderNotificationStore = {
  load(orderId: string): Promise<NoticeOrder | null>;
  read(orderId: string, eventType: OrderNotificationEvent): Promise<StoredNotice | null>;
  insert(orderId: string, eventType: OrderNotificationEvent): Promise<"inserted" | "exists" | "unavailable">;
  claim(row: StoredNotice): Promise<StoredNotice | null>;
  savePayload(row: StoredNotice, message: OrderNotificationMessage): Promise<StoredNotice | null>;
  finish(row: StoredNotice, sent: boolean): Promise<void>;
  send(message: OrderNotificationMessage & { idempotencyKey: string }): Promise<boolean | "unknown">;
  due(limit: number): Promise<StoredNotice[]>;
  reopen(orderId: string, eventType: OrderNotificationEvent): Promise<StoredNotice | null>;
  noteUnknown?(row: StoredNotice): Promise<void>;
  problems(orderId: string): Promise<OrderNotificationProblem[]>;
};

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function money(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function isSentEvent(value: string): value is OrderNotificationEvent {
  return (SENT_EVENTS as readonly string[]).includes(value);
}

function fulfillmentLabel(method: string | null, language: "ka" | "en"): string {
  const dictionary = language === "ka" ? ka : en;
  if (method === "pickup") return dictionary.fulfillmentPickup;
  if (method === "delivery") return dictionary.fulfillmentDelivery;
  return "—";
}

function paymentLabel(status: string | null, language: "ka" | "en"): string {
  const dictionary = language === "ka" ? ka : en;
  if (status === "paid") return dictionary.orderPaymentPaid;
  if (status === "pending") return dictionary.orderPaymentPending;
  if (status === "unpaid") return dictionary.orderPaymentUnpaidOnline;
  return dictionary.orderPaymentUnknown;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function linesFor(order: NoticeOrder, language: "ka" | "en"): string[] {
  const dictionary = language === "ka" ? ka : en;
  const itemLines = order.items.map(
    (item) => `${item.title} × ${item.quantity} — ${item.unitPrice} ${order.currency ?? "GEL"}`,
  );
  return [
    `${dictionary.orderNumberLabel}: ${order.orderNumber}`,
    `${dictionary.fulfillmentMethodLabel}: ${fulfillmentLabel(order.fulfillmentMethod, language)}`,
    `${dictionary.orderPaymentStatusLabel}: ${paymentLabel(order.paymentStatus, language)}`,
    ...itemLines,
    `${dictionary.orderTotal}: ${order.total} ${order.currency ?? "GEL"}`,
    order.deliveryFee
      ? `${dictionary.shipping}: ${order.deliveryFee} ${order.currency ?? "GEL"}`
      : "",
    `${dictionary.fullName}: ${order.customerName}`,
    `${dictionary.phoneNumber}: ${order.customerPhone}`,
    order.customerAddress ? `${dictionary.address}: ${order.customerAddress}` : "",
  ].filter(Boolean);
}

export function renderOrderNotification(
  order: NoticeOrder,
  eventType: OrderNotificationEvent,
  ownerEmail: string | null,
  adminUrl: string | null,
): OrderNotificationMessage | null {
  const customerEvent = eventType !== "admin_paid_order_notification";
  const to = customerEvent ? order.customerEmail : ownerEmail;
  if (!to) return null;

  const title = {
    order_received: "შეკვეთა მიღებულია / Order received",
    payment_confirmed: "გადახდა დადასტურებულია / Payment confirmed",
    admin_paid_order_notification: "გადახდილი შეკვეთა / Paid order",
    contract_confirmed: "ხელშეკრულება მიღებულია / Contract accepted",
  }[eventType];
  const kaLines = linesFor(order, "ka");
  const enLines = linesFor(order, "en");
  const terms = eventType === "contract_confirmed"
    ? [
      order.termsVersion ? `ვერსია / Version: ${order.termsVersion}` : "შენახული პირობების ვერსია ამ შეკვეთაზე არ არის. / This order has no stored terms version.",
      order.termsAcceptedAt ? `თანხმობის დრო / Accepted at: ${order.termsAcceptedAt}` : "",
      order.contractConfirmedAt ? `მიღების დრო / Contract accepted at: ${order.contractConfirmedAt}` : "",
      STORE_CONTACT.traderName.ka,
      STORE_CONTACT.traderName.en,
      `საიდენტიფიკაციო კოდი / ID: ${STORE_CONTACT.traderId}`,
      STORE_CONTACT.addressLines.ka.join(", "),
      STORE_CONTACT.addressLines.en.join(", "),
      STORE_CONTACT.phones.map((phone) => phone.display).join(", "),
      STORE_CONTACT.publicEmail,
      order.termsVersion && !order.termsKa && !order.termsEn
        ? "ამ ვერსიის შენახული ტექსტი არ არის. / The stored text for this version is missing."
        : "",
      order.termsKa ?? "",
      order.termsEn ?? "",
    ].filter(Boolean)
    : [];
  const ownerLines = eventType === "admin_paid_order_notification"
    ? [
      `${ka.orderNumberLabel}: ${order.orderNumber}`,
      `${en.orderNumberLabel}: ${order.orderNumber}`,
      `${ka.orderTotal}: ${order.total} ${order.currency ?? "GEL"}`,
      `${en.orderTotal}: ${order.total} ${order.currency ?? "GEL"}`,
      `${ka.orderPaymentStatusLabel}: ${paymentLabel(order.paymentStatus, "ka")}`,
      `${en.orderPaymentStatusLabel}: ${paymentLabel(order.paymentStatus, "en")}`,
      `${ka.fulfillmentMethodLabel}: ${fulfillmentLabel(order.fulfillmentMethod, "ka")}`,
      `${en.fulfillmentMethodLabel}: ${fulfillmentLabel(order.fulfillmentMethod, "en")}`,
      adminUrl ? `ადმინისტრატორის პანელი / Admin: ${adminUrl}` : "ადმინისტრატორის პანელი ხელმისაწვდომია ავტორიზებული ანგარიშით. / The admin panel is available to an authorized account.",
    ]
    : [];
  const customerLines = customerEvent ? [...kaLines, ...enLines, ...terms] : [];
  const text = [title, ...customerLines, ...ownerLines].filter(Boolean).join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;color:#18181b;font-family:Georgia,serif">
    <div style="max-width:640px;margin:0 auto;padding:24px">
      <div style="background:#09090b;color:#fff;padding:20px 24px;border-radius:16px 16px 0 0">
        <div style="font-size:13px;letter-spacing:.08em">BLADES.GE</div>
        <h1 style="margin:8px 0 0;font-size:24px">${escapeHtml(title)}</h1>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 16px 16px">
        ${[...customerLines, ...ownerLines].map((line) => `<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${escapeHtml(line)}</p>`).join("")}
      </div>
    </div>
  </body></html>`;

  return { to, subject: `Blades.ge — ${title} #${order.orderNumber}`, text, html };
}

function liveAllows(order: NoticeOrder, eventType: OrderNotificationEvent): boolean {
  return deriveOrderCommunicationEvents({
    orderId: order.id,
    status: order.status,
    fulfillmentMethod: order.fulfillmentMethod,
    paymentStatus: order.paymentStatus,
    contractConfirmedAt: order.contractConfirmedAt,
  }).some((event) => event.type === eventType);
}

export type OrderNotificationRequest = {
  event: OrderNotificationEvent;
  insert: "always" | "new_order_replay" | "never";
};

function canAttempt(row: StoredNotice): boolean {
  return row.status !== "sent" && row.status !== "exhausted" && row.attemptCount < MAX_ATTEMPTS;
}

async function dispatchNotice(
  order: NoticeOrder,
  row: StoredNotice,
  store: OrderNotificationStore,
  config: { ownerEmail: string | null; adminUrl: string | null },
): Promise<void> {
  if (!canAttempt(row)) return;
  const claimed = await store.claim(row);
  if (!claimed) return;
  let payload = claimed;
  if (!payload.to || !payload.subject || !payload.text || !payload.html) {
    const message = renderOrderNotification(
      order,
      claimed.eventType,
      config.ownerEmail,
      config.adminUrl ?? adminOrderUrl(order.id),
    );
    if (!message) {
      try {
        await store.finish(claimed, false);
      } catch {
        console.error("Order notification update failed", { code: "finish_failed" });
      }
      return;
    }
    const saved = await store.savePayload(claimed, message);
    if (!saved?.to || !saved.subject || !saved.text || !saved.html) return;
    payload = saved;
  }
  if (!payload.to || !payload.subject || !payload.text || !payload.html) return;
  const message = {
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    idempotencyKey: payload.providerKey,
  };
  let sent: boolean | "unknown" = false;
  try {
    sent = await store.send(message);
  } catch {
    sent = "unknown";
  }
  if (sent === "unknown") {
    if (store.noteUnknown) {
      await store.noteUnknown(payload);
    } else {
      try {
        await store.finish(payload, false);
      } catch {
        console.error("Order notification update failed", { code: "finish_failed" });
      }
    }
    return;
  }
  try {
    await store.finish(payload, sent);
  } catch {
    console.error("Order notification update failed", { code: "finish_failed" });
  }
}

export async function publishOrderNotifications(
  orderId: string,
  events: readonly OrderNotificationRequest[],
  store: OrderNotificationStore,
  config: { ownerEmail: string | null; adminUrl: string | null },
): Promise<void> {
  const order = await store.load(orderId);
  if (!order) return;

  for (const request of events) {
    const eventType = request.event;
    if (!isSentEvent(eventType)) continue;
    let row = await store.read(order.id, eventType);
    if (row && !canAttempt(row)) continue;
    if (!row) {
      const mayInsert = request.insert === "always"
        || (request.insert === "new_order_replay" && order.termsVersion !== null);
      if (!mayInsert || !liveAllows(order, eventType)) continue;
      const inserted = await store.insert(order.id, eventType);
      if (inserted === "unavailable") return;
      row = await store.read(order.id, eventType);
    }
    if (!row || !canAttempt(row)) continue;
    await dispatchNotice(order, row, store, config);
  }
}

export async function deliverDueOrderNotifications(
  store: OrderNotificationStore,
  config: { ownerEmail: string | null; adminUrl: string | null },
  limit = 8,
): Promise<void> {
  const rows = await store.due(limit);
  for (const row of rows) {
    const order = await store.load(row.orderId);
    if (!order) continue;
    await dispatchNotice(order, row, store, config);
  }
}

export async function reopenOrderNotification(
  orderId: string,
  eventType: OrderNotificationEvent,
  store: OrderNotificationStore,
  config: { ownerEmail: string | null; adminUrl: string | null },
): Promise<boolean> {
  const reopened = await store.reopen(orderId, eventType);
  if (!reopened) return false;
  const order = await store.load(orderId);
  if (!order) return false;
  await dispatchNotice(order, reopened, store, config);
  const saved = await store.read(orderId, eventType);
  return saved?.status === "sent";
}

function mapOrder(data: Record<string, unknown>, terms: { ka: string | null; en: string | null }): NoticeOrder | null {
  const id = text(data.id);
  const orderNumber = money(data.order_number);
  const customerName = text(data.customer_name);
  const customerPhone = text(data.customer_phone);
  const total = money(data.total_price);
  if (!id || !orderNumber || !customerName || !customerPhone || !total) return null;
  const items = Array.isArray(data.order_items)
    ? data.order_items.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const title = text(row.product_title);
      const unitPrice = money(row.product_price);
      const quantity = typeof row.quantity === "number" ? row.quantity : Number(row.quantity);
      if (!title || !unitPrice || !Number.isInteger(quantity) || quantity < 1) return [];
      return [{ title, unitPrice, quantity }];
    })
    : [];
  if (items.length === 0) return null;
  return {
    id,
    orderNumber,
    status: text(data.status),
    fulfillmentMethod: text(data.fulfillment_method),
    paymentStatus: text(data.payment_status),
    contractConfirmedAt: text(data.contract_confirmed_at),
    total,
    currency: text(data.currency),
    deliveryFee: money(data.delivery_fee),
    termsVersion: text(data.terms_version),
    termsAcceptedAt: text(data.terms_accepted_at),
    termsKa: terms.ka,
    termsEn: terms.en,
    customerName,
    customerEmail: text(data.customer_email),
    customerPhone,
    customerAddress: text(data.customer_address),
    items,
  };
}

function adminOrderUrl(orderId: string): string | null {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
  if (!site.startsWith("https://")) return null;
  return `${site.replace(/\/$/, "")}/admin/orders/${orderId}`;
}

function mailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const fromEmail = process.env.CONTACT_FROM_EMAIL?.trim() ?? "";
  const ownerEmail = process.env.ORDER_NOTIFICATION_OWNER_EMAIL?.trim() ?? "";
  return {
    canSend: Boolean(apiKey && fromEmail),
    apiKey,
    fromEmail,
    ownerEmail: ownerEmail || null,
  };
}

async function loadNotice(orderId: string): Promise<NoticeOrder | null> {
  const supabase = createAdminClient();
  const full = await supabase
    .from("orders")
    .select("id, order_number, status, fulfillment_method, payment_method, payment_status, total_price, currency, delivery_fee, terms_version, terms_accepted_at, contract_confirmed_at, customer_name, customer_email, customer_phone, customer_address, order_items(product_title, product_price, quantity)")
    .eq("id", orderId)
    .maybeSingle();
  const base = full.error
    ? await supabase
      .from("orders")
      .select("id, order_number, status, fulfillment_method, payment_method, payment_status, total_price, customer_name, customer_email, customer_phone, customer_address, order_items(product_title, product_price, quantity)")
      .eq("id", orderId)
      .maybeSingle()
    : full;
  if (base.error || !base.data) return null;
  const version = text((base.data as { terms_version?: unknown }).terms_version);
  let terms = { ka: null as string | null, en: null as string | null };
  if (version) {
    const stored = await supabase
      .from("terms_versions")
      .select("body_ka, body_en")
      .eq("version", version)
      .maybeSingle();
    if (!stored.error && stored.data) {
      terms = {
        ka: text(stored.data.body_ka),
        en: text(stored.data.body_en),
      };
    }
  }
  return mapOrder(base.data as Record<string, unknown>, terms);
}

function isNoticeStatus(value: unknown): value is OrderNotificationStatus {
  return value === "pending" || value === "sent" || value === "failed" || value === "exhausted";
}

function mapStored(orderId: string, eventType: OrderNotificationEvent, data: Record<string, unknown>): StoredNotice | null {
  if (!isNoticeStatus(data.status) || typeof data.provider_key !== "string") return null;
  return {
    orderId,
    eventType,
    providerKey: data.provider_key,
    to: text(data.recipient),
    subject: text(data.subject),
    text: text(data.body_text),
    html: text(data.body_html),
    status: data.status,
    attemptCount: Number(data.attempt_count) || 0,
    errorCode: text(data.error_code),
    createdAt: text(data.created_at),
  };
}

const STORED_COLUMNS = "order_id, event_type, provider_key, recipient, subject, body_text, body_html, status, attempt_count, error_code, created_at";
const PROVIDER_OUTCOME_UNKNOWN = "provider_outcome_unknown";
const PROVIDER_IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

function defaultStore(): OrderNotificationStore {
  return {
    load: loadNotice,
    async read(orderId, eventType) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .select(STORED_COLUMNS)
        .eq("order_id", orderId)
        .eq("event_type", eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .maybeSingle();
      if (error || !data) return null;
      return mapStored(orderId, eventType, data);
    },
    async insert(orderId, eventType) {
      const supabase = createAdminClient();
      const { error } = await supabase.from("order_notification_outbox").insert({
        order_id: orderId,
        event_type: eventType,
        channel: ORDER_NOTIFICATION_CHANNEL,
        status: "pending",
        attempt_count: 0,
      });
      if (!error) return "inserted";
      if (error.code === "23505") return "exists";
      console.error("Order notification outbox unavailable", { code: error.code ?? "unknown" });
      return "unavailable";
    },
    async claim(row) {
      if (
        row.errorCode === PROVIDER_OUTCOME_UNKNOWN
        && row.createdAt
        && Date.now() - Date.parse(row.createdAt) >= PROVIDER_IDEMPOTENCY_WINDOW_MS
      ) {
        return null;
      }
      const supabase = createAdminClient();
      const nextAttempt = row.attemptCount + 1;
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .update({ attempt_count: nextAttempt, status: "pending" })
        .eq("order_id", row.orderId)
        .eq("event_type", row.eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .eq("attempt_count", row.attemptCount)
        .in("status", ["pending", "failed"])
        .select(STORED_COLUMNS)
        .maybeSingle();
      if (error || !data) return null;
      return mapStored(row.orderId, row.eventType, data);
    },
    async savePayload(row, message) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .update({
          recipient: message.to,
          subject: message.subject,
          body_text: message.text,
          body_html: message.html,
        })
        .eq("order_id", row.orderId)
        .eq("event_type", row.eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .eq("attempt_count", row.attemptCount)
        .is("body_text", null)
        .select(STORED_COLUMNS)
        .maybeSingle();
      if (error || !data) return null;
      return mapStored(row.orderId, row.eventType, data);
    },
    async finish(row, sent) {
      const supabase = createAdminClient();
      const status = sent ? "sent" : row.attemptCount >= MAX_ATTEMPTS ? "exhausted" : "failed";
      const { error } = await supabase
        .from("order_notification_outbox")
        .update({
          status,
          error_code: sent ? null : "provider_rejected",
          sent_at: sent ? new Date().toISOString() : null,
        })
        .eq("order_id", row.orderId)
        .eq("event_type", row.eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .eq("attempt_count", row.attemptCount)
        .neq("status", "sent");
      if (error) console.error("Order notification update failed", { code: error.code ?? "unknown" });
    },
    async send(message) {
      const config = mailConfig();
      if (!config.canSend) return false;
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": message.idempotencyKey,
          },
          body: JSON.stringify({
            from: config.fromEmail,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok) console.error("Order notification send failed", { status: response.status });
        return response.ok;
      } catch {
        console.error("Order notification send failed", { status: "network" });
        return "unknown";
      }
    },
    async noteUnknown(row) {
      const supabase = createAdminClient();
      const { error } = await supabase
        .from("order_notification_outbox")
        .update({ status: "failed", error_code: PROVIDER_OUTCOME_UNKNOWN })
        .eq("order_id", row.orderId)
        .eq("event_type", row.eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .eq("attempt_count", row.attemptCount)
        .neq("status", "sent");
      if (error) console.error("Order notification update failed", { code: error.code ?? "unknown" });
    },
    async due(limit) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .select(STORED_COLUMNS)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .in("status", ["pending", "failed"])
        .lt("attempt_count", MAX_ATTEMPTS)
        .order("created_at", { ascending: true })
        .limit(Math.max(limit, 1) * 4);
      if (error || !data) return [];
      const now = Date.now();
      return data.flatMap((row) => {
        const eventType = text(row.event_type);
        const orderId = text(row.order_id);
        if (!eventType || !orderId || !isSentEvent(eventType)) return [];
        const mapped = mapStored(orderId, eventType, row);
        if (!mapped) return [];
        const createdAt = mapped.createdAt ? Date.parse(mapped.createdAt) : Number.NaN;
        if (
          mapped.errorCode === PROVIDER_OUTCOME_UNKNOWN
          && Number.isFinite(createdAt)
          && now - createdAt >= PROVIDER_IDEMPOTENCY_WINDOW_MS
        ) {
          return [];
        }
        return [mapped];
      }).slice(0, limit);
    },
    async reopen(orderId, eventType) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .update({ status: "pending", attempt_count: 0, error_code: null })
        .eq("order_id", orderId)
        .eq("event_type", eventType)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .in("status", ["failed", "exhausted"])
        .or(`error_code.is.null,error_code.neq.${PROVIDER_OUTCOME_UNKNOWN}`)
        .select(STORED_COLUMNS)
        .maybeSingle();
      if (error || !data) return null;
      return mapStored(orderId, eventType, data);
    },
    async problems(orderId) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("order_notification_outbox")
        .select("event_type, status, attempt_count")
        .eq("order_id", orderId)
        .eq("channel", ORDER_NOTIFICATION_CHANNEL)
        .in("status", ["failed", "exhausted"]);
      if (error || !data) return [];
      return data.flatMap((row) => {
        const eventType = text(row.event_type);
        if (!eventType || !isSentEvent(eventType)) return [];
        if (row.status !== "failed" && row.status !== "exhausted") return [];
        return [{
          eventType,
          status: row.status,
          attemptCount: Number(row.attempt_count) || 0,
        }];
      });
    },
  };
}

export async function publishStoredOrderNotifications(
  orderId: string,
  events: readonly OrderNotificationRequest[],
): Promise<void> {
  try {
    const config = mailConfig();
    await publishOrderNotifications(orderId, events, defaultStore(), {
      ownerEmail: config.ownerEmail,
      adminUrl: adminOrderUrl(orderId),
    });
  } catch {
    console.error("Order notification failed", { code: "publish_failed" });
  }
}

export async function deliverStoredOrderNotifications(): Promise<void> {
  try {
    const config = mailConfig();
    await deliverDueOrderNotifications(defaultStore(), {
      ownerEmail: config.ownerEmail,
      adminUrl: null,
    });
  } catch {
    console.error("Order notification retry failed", { code: "retry_failed" });
  }
}

export async function listStoredOrderNotificationProblems(
  orderId: string,
): Promise<OrderNotificationProblem[]> {
  try {
    return await defaultStore().problems(orderId);
  } catch {
    return [];
  }
}

export async function reopenStoredOrderNotification(
  orderId: string,
  eventType: OrderNotificationEvent,
): Promise<boolean> {
  try {
    const config = mailConfig();
    return await reopenOrderNotification(orderId, eventType, defaultStore(), {
      ownerEmail: config.ownerEmail,
      adminUrl: adminOrderUrl(orderId),
    });
  } catch {
    console.error("Order notification retry failed", { code: "reopen_failed" });
    return false;
  }
}

export async function publishPaidOrderNotifications(data: unknown): Promise<void> {
  if (!data || typeof data !== "object") return;
  const result = data as { result?: unknown; order_id?: unknown };
  if (result.result !== "applied_paid" && result.result !== "already_paid") return;
  if (typeof result.order_id !== "string" || !result.order_id) return;
  const insert = result.result === "applied_paid" ? "always" : "new_order_replay";
  await publishStoredOrderNotifications(result.order_id, [
    { event: "payment_confirmed", insert },
    { event: "admin_paid_order_notification", insert },
    { event: "order_received", insert: "never" },
  ]);
}
