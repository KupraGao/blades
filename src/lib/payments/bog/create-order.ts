import { createHash } from "node:crypto";

import { getBogAccessToken } from "./auth";
import { tagBankOrderDispatch } from "./bank-order-dispatch";
import {
  assertBogServerOnly,
  getBogCreateOrderUrl,
  getBogPaymentRedirectHost,
  resolveBogEndpoints,
  type BogEnvironment,
} from "./config";
import { providerFailure, isRecord, readJsonBody } from "./http";

export type BogCreateOrderLanguage = "ka" | "en";
export type BogCreateOrderCurrency = "GEL" | "USD" | "EUR" | "GBP";
export type BogCreateOrderCapture = "automatic" | "manual";

export type BogCreateOrderBasketItem = {
  product_id: string;
  quantity: number;
  unit_price: number;
  description?: string;
};

export type BogCreateOrderInput = {
  callback_url: string;
  external_order_id: string;
  purchase_units: {
    currency: BogCreateOrderCurrency;
    total_amount: number;
    basket: BogCreateOrderBasketItem[];
  };
  redirect_urls?: {
    success?: string;
    fail?: string;
  };
  language?: BogCreateOrderLanguage;
  capture?: BogCreateOrderCapture;
  ttl?: number;
  idempotencyKey: string;
};

export type BogCreateOrderResult = {
  orderId: string;
  redirectUrl: string;
};

const CURRENCIES: readonly BogCreateOrderCurrency[] = [
  "GEL",
  "USD",
  "EUR",
  "GBP",
];

function requireNonEmptyString(value: string | undefined, label: string): string {
  const trimmed = value?.trim() ?? "";

  if (!trimmed) {
    throw providerFailure(
      "malformed",
      `BOG create-order ${label} is required.`,
    );
  }

  return trimmed;
}

function invalid(label: string): never {
  throw providerFailure(
    "malformed",
    `BOG create-order ${label} is invalid.`,
  );
}

function unexpectedResponse(): never {
  throw providerFailure(
    "malformed",
    "BOG create-order returned an unexpected response.",
  );
}

const UNKNOWN_CREATE_ORDER_ERROR = "unknown_create_order_error";
const UNKNOWN_REASON = "unknown_reason";
const PROVIDER_MESSAGE_WITHHELD = "withheld";
const PROVIDER_MESSAGE_REDACTION = "[redacted]";
const PROVIDER_MESSAGE_MAX_CHARS = 80;
export const BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES = 8192;
const CREATE_ORDER_MESSAGE_CHAR_LIMIT = 200;
const SAFE_ERROR_CODE = /^[a-z][a-z0-9_]{0,48}$/;
const SAFE_PROVIDER_PHRASE = /^[A-Za-z][A-Za-z ]{0,40}$/;
const LONG_HEX = /^[0-9a-f]{16,}$/i;
const CONTROL_OR_MULTILINE = /[\u0000-\u001F\u007F\u2028\u2029]/;
const SAFE_MESSAGE_REMAINDER = /^[A-Za-z0-9\u10A0-\u10FF\u1C90-\u1CBF .,:'-]*$/;
// Create Order and the payments response-code page do not publish message
// strings. Exact matches can be added only after the bank documents or
// confirms them. Guessed text stays unknown_reason and is never logged.
const DOCUMENTED_CREATE_ORDER_MESSAGES: ReadonlyMap<string, string> = new Map();
// Temporary production diagnostic. Remove providerCode and providerMessage
// after the Create Order HTTP 400 cause is identified. Free-text filtering
// is not a complete privacy guarantee.
const SAFE_CONTENT_TYPES = new Set([
  "application/json",
  "application/problem+json",
  "text/html",
  "text/plain",
]);
const FIELD_SEGMENT = /^([a-z_]+)((?:\[\d+\])*)$/;
const ERROR_CODE_KEYS = [
  "error",
  "code",
  "key",
  "error_code",
  "errorCode",
  "type",
  "reason",
] as const;
const FIELD_KEYS = ["field", "property", "param", "parameter"] as const;
const SAFE_FIELD_NAMES = new Set([
  "callback_url",
  "external_order_id",
  "purchase_units",
  "currency",
  "total_amount",
  "basket",
  "product_id",
  "quantity",
  "unit_price",
  "description",
  "redirect_urls",
  "success",
  "fail",
  "capture",
  "ttl",
  "language",
  "payment_method",
  "buyer",
  "idempotency_key",
]);

type CreateOrderFailureDiagnostic = {
  createOrderError: string;
  field?: string;
  messagePresent: boolean;
  mappedMessageCode: string | null;
  providerCode?: string;
  providerMessage?: string;
};

type CreateOrderContentType =
  | "absent"
  | "other"
  | "application/json"
  | "application/problem+json"
  | "text/html"
  | "text/plain";

type CreateOrderResponseType =
  | "none"
  | "empty"
  | "json_object"
  | "json_array"
  | "json_other"
  | "html"
  | "text"
  | "unreadable";

type CreateOrderFailureLog = {
  operation: "bog_create_order";
  environment: BogEnvironment;
  failure: "http_response" | "transport_error";
  status?: number;
  contentType: CreateOrderContentType;
  bodyBytes: number;
  truncated: boolean;
  responseType: CreateOrderResponseType;
  createOrderError: string;
  field?: string;
  messagePresent: boolean;
  reason?: string;
  providerCode?: string;
  providerMessage?: string;
  attemptCorrelation: string;
};

function readSafeErrorCode(value: unknown): string | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 999
  ) {
    return String(value);
  }

  if (typeof value !== "string") {
    return null;
  }

  const code = value.trim();

  if (!SAFE_ERROR_CODE.test(code) || LONG_HEX.test(code)) {
    return null;
  }

  return code;
}

function readSafeFieldName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const field = value.trim();
  const segments = field.split(".");

  if (!field || field.length > 80 || segments.length === 0 || segments.length > 6) {
    return null;
  }

  for (const segment of segments) {
    const indexed = FIELD_SEGMENT.exec(segment);

    if (!indexed || !SAFE_FIELD_NAMES.has(indexed[1])) {
      return null;
    }
  }

  return field;
}

function readNamedValue(
  payload: Record<string, unknown>,
  keys: readonly string[],
  read: (value: unknown) => string | null,
): string | null {
  for (const key of keys) {
    if (!Object.hasOwn(payload, key)) {
      continue;
    }

    const value = read(payload[key]);

    if (value) {
      return value;
    }
  }

  return null;
}

function readCreateOrderFailureDiagnostic(
  payload: Record<string, unknown>,
): CreateOrderFailureDiagnostic {
  let createOrderError = readNamedValue(payload, ERROR_CODE_KEYS, readSafeErrorCode);
  let field = readNamedValue(payload, FIELD_KEYS, readSafeFieldName);

  if (Array.isArray(payload.errors)) {
    for (const item of payload.errors.slice(0, 5)) {
      if (!isRecord(item)) {
        continue;
      }

      createOrderError ??= readNamedValue(item, ERROR_CODE_KEYS, readSafeErrorCode);
      field ??= readNamedValue(item, FIELD_KEYS, readSafeFieldName);

      if (createOrderError && field) {
        break;
      }
    }
  }

  const message = readCreateOrderMessage(payload);
  const providerCode = readProviderCodeFromPayload(payload);

  return {
    createOrderError: createOrderError ?? message.mappedCode ?? UNKNOWN_CREATE_ORDER_ERROR,
    ...(field ? { field } : {}),
    messagePresent: message.present,
    mappedMessageCode: message.mappedCode,
    ...(providerCode ? { providerCode } : {}),
    ...(message.providerMessage ? { providerMessage: message.providerMessage } : {}),
  };
}

export function matchDocumentedCreateOrderMessage(
  message: string,
  documented: ReadonlyMap<string, string> = DOCUMENTED_CREATE_ORDER_MESSAGES,
): string | null {
  const code = documented.get(message);

  if (!code || !SAFE_ERROR_CODE.test(code) || LONG_HEX.test(code)) {
    return null;
  }

  return code;
}

export function bogCreateOrderAttemptCorrelation(idempotencyKey: string): string {
  return createHash("sha256").update(idempotencyKey, "utf8").digest("hex").slice(0, 16);
}

function readProviderCode(value: unknown): string | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 999
  ) {
    return String(value);
  }

  if (typeof value !== "string") {
    return null;
  }

  const code = value.trim();

  if (!code || code.includes("/") || code.includes(":") || code.includes("@")) {
    return null;
  }

  if (SAFE_ERROR_CODE.test(code) && !LONG_HEX.test(code)) {
    return code;
  }

  if (SAFE_PROVIDER_PHRASE.test(code)) {
    return code;
  }

  return null;
}

function readProviderCodeFromPayload(
  payload: Record<string, unknown>,
): string | undefined {
  for (const key of ["error", "code"] as const) {
    if (!Object.hasOwn(payload, key)) {
      continue;
    }

    const code = readProviderCode(payload[key]);

    if (code) {
      return code;
    }
  }

  return undefined;
}

function limitCodePoints(value: string, maxChars: number): string {
  const chars = Array.from(value);

  if (chars.length <= maxChars) {
    return value;
  }

  return chars.slice(0, maxChars).join("");
}

function cutsRedaction(full: string, limited: string): boolean {
  if (limited === full) {
    return false;
  }

  let index = 0;

  while (index < full.length) {
    const start = full.indexOf(PROVIDER_MESSAGE_REDACTION, index);

    if (start === -1) {
      return false;
    }

    const end = start + PROVIDER_MESSAGE_REDACTION.length;

    if (start < limited.length && end > limited.length) {
      return true;
    }

    index = end;
  }

  return false;
}

function redactProviderMessage(value: string): string {
  return value
    .replace(/https?:\/\/\S+/gi, PROVIDER_MESSAGE_REDACTION)
    .replace(/\bwww\.\S+/gi, PROVIDER_MESSAGE_REDACTION)
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      PROVIDER_MESSAGE_REDACTION,
    )
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      PROVIDER_MESSAGE_REDACTION,
    )
    .replace(/\b(?:bearer|authorization)\b\s+\S+/gi, PROVIDER_MESSAGE_REDACTION)
    .replace(
      /\S*(?:bearer|token|secret|password|authorization)\S*/gi,
      PROVIDER_MESSAGE_REDACTION,
    )
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi, PROVIDER_MESSAGE_REDACTION)
    .replace(/\d{6,}/g, PROVIDER_MESSAGE_REDACTION);
}

function providerMessageRemainderIsSafe(value: string): boolean {
  const remainder = value.split(PROVIDER_MESSAGE_REDACTION).join("");

  return SAFE_MESSAGE_REMAINDER.test(remainder);
}

function sanitizeProviderMessage(value: string): string {
  if (CONTROL_OR_MULTILINE.test(value)) {
    return PROVIDER_MESSAGE_WITHHELD;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return PROVIDER_MESSAGE_WITHHELD;
  }

  const redacted = redactProviderMessage(trimmed);

  if (
    redacted.includes("@") ||
    redacted.includes("://") ||
    redacted.includes("//") ||
    !providerMessageRemainderIsSafe(redacted)
  ) {
    return PROVIDER_MESSAGE_WITHHELD;
  }

  const limited = limitCodePoints(redacted, PROVIDER_MESSAGE_MAX_CHARS);

  if (
    cutsRedaction(redacted, limited) ||
    !providerMessageRemainderIsSafe(limited)
  ) {
    return PROVIDER_MESSAGE_WITHHELD;
  }

  return limited;
}

function readCreateOrderMessage(
  payload: Record<string, unknown>,
): { present: boolean; mappedCode: string | null; providerMessage?: string } {
  if (typeof payload.message !== "string") {
    return { present: false, mappedCode: null };
  }

  const message = payload.message.trim();

  if (!message) {
    return { present: false, mappedCode: null };
  }

  const providerMessage = sanitizeProviderMessage(payload.message);

  if (message.length > CREATE_ORDER_MESSAGE_CHAR_LIMIT) {
    return { present: true, mappedCode: null, providerMessage };
  }

  return {
    present: true,
    mappedCode: matchDocumentedCreateOrderMessage(message),
    providerMessage,
  };
}

function readContentType(header: string | null): CreateOrderContentType {
  if (!header) {
    return "absent";
  }

  const media = header.split(";", 1)[0]?.trim().toLowerCase() ?? "";

  if (SAFE_CONTENT_TYPES.has(media)) {
    return media as CreateOrderContentType;
  }

  return "other";
}

function looksLikeHtml(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("<") && trimmed.includes(">");
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

async function readBoundedResponseBody(
  response: Response,
): Promise<{ bytes: Uint8Array; truncated: boolean; unreadable: boolean }> {
  const reader = response.body?.getReader();

  if (!reader) {
    return { bytes: new Uint8Array(0), truncated: false, unreadable: false };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      if (!value?.byteLength) {
        continue;
      }

      const room = BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES - total;

      if (value.byteLength > room) {
        if (room > 0) {
          chunks.push(value.subarray(0, room));
          total += room;
        }

        truncated = true;
        break;
      }

      chunks.push(value);
      total += value.byteLength;

      if (total === BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES) {
        const extra = await reader.read();
        truncated = !extra.done && (extra.value?.byteLength ?? 0) > 0;
        break;
      }
    }
  } catch {
    return { bytes: new Uint8Array(0), truncated: false, unreadable: true };
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  return { bytes: concatBytes(chunks, total), truncated, unreadable: false };
}

function readResponseShape(
  bytes: Uint8Array,
  contentType: CreateOrderContentType,
  unreadable: boolean,
): {
  responseType: CreateOrderResponseType;
  diagnostic: CreateOrderFailureDiagnostic;
} {
  const fallback: CreateOrderFailureDiagnostic = {
    createOrderError: UNKNOWN_CREATE_ORDER_ERROR,
    messagePresent: false,
    mappedMessageCode: null,
  };

  if (unreadable) {
    return { responseType: "unreadable", diagnostic: fallback };
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);

  if (!text.trim()) {
    return { responseType: "empty", diagnostic: fallback };
  }

  try {
    const parsed: unknown = JSON.parse(text);

    if (isRecord(parsed)) {
      return {
        responseType: "json_object",
        diagnostic: readCreateOrderFailureDiagnostic(parsed),
      };
    }

    return {
      responseType: Array.isArray(parsed) ? "json_array" : "json_other",
      diagnostic: fallback,
    };
  } catch {
    if (contentType === "text/html" || looksLikeHtml(text)) {
      return { responseType: "html", diagnostic: fallback };
    }

    if (contentType === "text/plain") {
      return { responseType: "text", diagnostic: fallback };
    }

    return { responseType: "unreadable", diagnostic: fallback };
  }
}

function createOrderFailureLog(
  environment: BogEnvironment,
  idempotencyKey: string,
  details: Omit<
    CreateOrderFailureLog,
    "operation" | "environment" | "attemptCorrelation"
  >,
): CreateOrderFailureLog {
  return {
    operation: "bog_create_order",
    environment,
    ...details,
    attemptCorrelation: bogCreateOrderAttemptCorrelation(idempotencyKey),
  };
}

async function logFailedCreateOrderResponse(
  response: Response,
  environment: BogEnvironment,
  idempotencyKey: string,
): Promise<void> {
  const contentType = readContentType(response.headers.get("content-type"));
  const body = await readBoundedResponseBody(response);
  const shape = readResponseShape(body.bytes, contentType, body.unreadable);
  const reason = shape.diagnostic.messagePresent
    ? shape.diagnostic.mappedMessageCode ?? UNKNOWN_REASON
    : undefined;

  console.error(
    "BOG create-order request failed",
    createOrderFailureLog(environment, idempotencyKey, {
      failure: "http_response",
      status: response.status,
      contentType,
      bodyBytes: body.bytes.byteLength,
      truncated: body.truncated,
      responseType: shape.responseType,
      createOrderError: shape.diagnostic.createOrderError,
      ...(shape.diagnostic.field ? { field: shape.diagnostic.field } : {}),
      messagePresent: shape.diagnostic.messagePresent,
      ...(reason ? { reason } : {}),
      ...(shape.diagnostic.providerCode
        ? { providerCode: shape.diagnostic.providerCode }
        : {}),
      ...(shape.diagnostic.providerMessage
        ? { providerMessage: shape.diagnostic.providerMessage }
        : {}),
    }),
  );
}

const IDEMPOTENCY_KEY_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertIdempotencyKey(value: string): string {
  const key = requireNonEmptyString(value, "idempotencyKey");

  if (!IDEMPOTENCY_KEY_V4.test(key)) {
    invalid("idempotencyKey");
  }

  return key;
}

export function buildCreateOrderHeaders(
  accessToken: string,
  idempotencyKey: string,
  language?: BogCreateOrderLanguage,
): Record<string, string> {
  const key = assertIdempotencyKey(idempotencyKey);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "Idempotency-Key": key,
  };

  if (language) {
    headers["Accept-Language"] = language;
  }

  return headers;
}

function assertAbsoluteHttpsUrl(value: string, label: string): string {
  const trimmed = requireNonEmptyString(value, label);
  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    invalid(label);
  }

  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) {
    invalid(label);
  }

  return trimmed;
}

function lariToTetri(amount: number, label: string): number {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    invalid(label);
  }

  const scaled = amount * 100;
  const tetri = Math.round(scaled);

  if (
    !Number.isSafeInteger(tetri) ||
    tetri <= 0 ||
    Math.abs(scaled - tetri) > 1e-6
  ) {
    invalid(label);
  }

  return tetri;
}

function assertQuantity(quantity: number): number {
  if (
    typeof quantity !== "number" ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  ) {
    invalid("basket.quantity");
  }

  return quantity;
}

function assertTtl(value: number): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 2 ||
    value > 1440
  ) {
    invalid("ttl");
  }

  return value;
}

function assertCurrency(value: string): BogCreateOrderCurrency {
  if (!(CURRENCIES as readonly string[]).includes(value)) {
    invalid("purchase_units.currency");
  }

  return value as BogCreateOrderCurrency;
}

export function buildCreateOrderBody(
  input: BogCreateOrderInput,
): Record<string, unknown> {
  const callbackUrl = assertAbsoluteHttpsUrl(input.callback_url, "callback_url");
  const externalOrderId = requireNonEmptyString(
    input.external_order_id,
    "external_order_id",
  );
  const currency = assertCurrency(
    requireNonEmptyString(
      input.purchase_units.currency,
      "purchase_units.currency",
    ),
  );
  const totalTetri = lariToTetri(
    input.purchase_units.total_amount,
    "purchase_units.total_amount",
  );

  if (!Array.isArray(input.purchase_units.basket) || input.purchase_units.basket.length === 0) {
    throw providerFailure(
      "malformed",
      "BOG create-order purchase_units.basket is required.",
    );
  }

  let basketTetri = 0;
  const basket = input.purchase_units.basket.map((item) => {
    const productId = requireNonEmptyString(item.product_id, "basket.product_id");
    const quantity = assertQuantity(item.quantity);
    const unitTetri = lariToTetri(item.unit_price, "basket.unit_price");
    const lineTetri = unitTetri * quantity;

    if (!Number.isSafeInteger(lineTetri)) {
      invalid("basket.unit_price");
    }

    basketTetri += lineTetri;

    if (!Number.isSafeInteger(basketTetri)) {
      invalid("purchase_units.total_amount");
    }

    const row: Record<string, unknown> = {
      product_id: productId,
      quantity,
      unit_price: unitTetri / 100,
    };

    if (item.description !== undefined) {
      row.description = item.description;
    }

    return row;
  });

  if (basketTetri !== totalTetri) {
    invalid("purchase_units.total_amount");
  }

  const body: Record<string, unknown> = {
    callback_url: callbackUrl,
    external_order_id: externalOrderId,
    purchase_units: {
      currency,
      total_amount: totalTetri / 100,
      basket,
    },
  };

  if (input.redirect_urls) {
    const redirectUrls: Record<string, string> = {};

    if (input.redirect_urls.success?.trim()) {
      redirectUrls.success = assertAbsoluteHttpsUrl(
        input.redirect_urls.success,
        "redirect_urls.success",
      );
    }

    if (input.redirect_urls.fail?.trim()) {
      redirectUrls.fail = assertAbsoluteHttpsUrl(
        input.redirect_urls.fail,
        "redirect_urls.fail",
      );
    }

    if (Object.keys(redirectUrls).length > 0) {
      body.redirect_urls = redirectUrls;
    }
  }

  if (input.capture !== undefined) {
    if (input.capture !== "automatic" && input.capture !== "manual") {
      invalid("capture");
    }

    body.capture = input.capture;
  }

  if (input.ttl !== undefined) {
    body.ttl = assertTtl(input.ttl);
  }

  return body;
}

export function readCreateOrderResult(payload: unknown): BogCreateOrderResult {
  if (!isRecord(payload) || typeof payload.id !== "string" || !payload.id.trim()) {
    unexpectedResponse();
  }

  const links = isRecord(payload._links) ? payload._links : null;
  const redirect = links && isRecord(links.redirect) ? links.redirect : null;
  const redirectUrl =
    redirect && typeof redirect.href === "string" ? redirect.href.trim() : "";

  if (!redirectUrl) {
    unexpectedResponse();
  }

  let url: URL;

  try {
    url = new URL(redirectUrl);
  } catch {
    unexpectedResponse();
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !url.hostname ||
    url.port !== "" ||
    url.hostname !== getBogPaymentRedirectHost()
  ) {
    unexpectedResponse();
  }

  return {
    orderId: payload.id.trim(),
    redirectUrl,
  };
}

export async function createBogOrder(
  input: BogCreateOrderInput,
  options?: {
    beforeCreateOrder?: () => Promise<void>;
    rawBody?: string;
    replay?: boolean;
  },
): Promise<BogCreateOrderResult> {
  assertBogServerOnly();

  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  const rawBody = options?.rawBody;
  const dispatchOnSetupFailure = options?.replay ? "uncertain" : "unsent";

  if (options?.replay && !rawBody?.trim()) {
    throw tagBankOrderDispatch(
      providerFailure("malformed", "Stored BOG create-order body is required for replay."),
      "uncertain",
    );
  }

  if (rawBody !== undefined && !rawBody.trim()) {
    throw tagBankOrderDispatch(
      providerFailure("malformed", "Stored BOG create-order body is empty."),
      dispatchOnSetupFailure,
    );
  }

  const requestBody = rawBody ? null : buildCreateOrderBody(input);
  let accessToken: string;
  let environment: BogEnvironment;

  try {
    accessToken = await getBogAccessToken();
    environment = resolveBogEndpoints().environment;
  } catch (error) {
    if (error instanceof Error) {
      throw tagBankOrderDispatch(error, dispatchOnSetupFailure);
    }

    throw error;
  }

  if (options?.beforeCreateOrder) {
    try {
      await options.beforeCreateOrder();
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error("BOG create-order attempt was not recorded.");

      throw tagBankOrderDispatch(failure, "uncertain");
    }
  }

  const headers = buildCreateOrderHeaders(
    accessToken,
    idempotencyKey,
    input.language,
  );

  let response: Response;

  try {
    response = await fetch(getBogCreateOrderUrl(), {
      method: "POST",
      headers,
      body: rawBody ?? JSON.stringify(requestBody),
      cache: "no-store",
    });
  } catch (cause) {
    console.error(
      "BOG create-order request failed",
      createOrderFailureLog(environment, idempotencyKey, {
        failure: "transport_error",
        contentType: "absent",
        bodyBytes: 0,
        truncated: false,
        responseType: "none",
        createOrderError: UNKNOWN_CREATE_ORDER_ERROR,
        messagePresent: false,
      }),
    );

    throw tagBankOrderDispatch(
      providerFailure(
        "network",
        "BOG create-order request failed.",
        undefined,
        cause,
      ),
      "uncertain",
    );
  }

  if (!response.ok) {
    const kind =
      response.status === 401 || response.status === 403
        ? "authentication"
        : "network";

    await logFailedCreateOrderResponse(response, environment, idempotencyKey);

    throw tagBankOrderDispatch(
      providerFailure(kind, "BOG create-order request failed.", response.status),
      "uncertain",
    );
  }

  try {
    const payload = await readJsonBody(response);
    return readCreateOrderResult(payload);
  } catch (error) {
    if (error instanceof Error) {
      throw tagBankOrderDispatch(error, "uncertain");
    }

    throw error;
  }
}
