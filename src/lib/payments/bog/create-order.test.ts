import assert from "node:assert/strict";

import {
  BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES,
  bogCreateOrderAttemptCorrelation,
  buildCreateOrderBody,
  buildCreateOrderHeaders,
  createBogOrder,
  matchDocumentedCreateOrderMessage,
  readCreateOrderResult,
  type BogCreateOrderInput,
} from "./create-order";
import { readBankOrderDispatch } from "./bank-order-dispatch";
import { BogError, type BogErrorKind } from "./errors";
import { BogCreateOrderAttemptNotDeployed } from "../../orders/release-unsent-online-order";

const KEY = "550e8400-e29b-41d4-a716-446655440000";
const KEY_UPPER = "550E8400-E29B-41D4-A716-446655440000";
const PRODUCTION_OAUTH_URL =
  "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token";
const SANDBOX_OAUTH_URL =
  "https://oauth2-sandbox.bog.ge/auth/realms/bog/protocol/openid-connect/token";
const PRODUCTION_CREATE_ORDER_URL =
  "https://api.bog.ge/payments/v1/ecommerce/orders";
const SANDBOX_CREATE_ORDER_URL =
  "https://api-sandbox.bog.ge/payments/v1/ecommerce/orders";
const PRODUCTION_REDIRECT = "https://payment.bog.ge/?order_id=order-1";
const SANDBOX_REDIRECT = "https://payment-sandbox.bog.ge/?order_id=order-1";

const ENV_KEYS = [
  "BOG_ENVIRONMENT",
  "BOG_CREDENTIAL_ENVIRONMENT",
  "BOG_CLIENT_ID",
  "BOG_CLIENT_SECRET",
] as const;

type EnvKey = (typeof ENV_KEYS)[number];

const realFetch = globalThis.fetch;

const disabledFetch: typeof fetch = async () => {
  throw new Error("network disabled");
};

function orderInput(
  overrides: Partial<BogCreateOrderInput> = {},
): BogCreateOrderInput {
  return {
    callback_url: "https://shop.example/api/payments/bog/callback",
    external_order_id: "order-1",
    idempotencyKey: KEY,
    purchase_units: {
      currency: "GEL",
      total_amount: 10,
      basket: [
        {
          product_id: "sku-1",
          quantity: 2,
          unit_price: 5,
          description: "Blade",
        },
      ],
    },
    ...overrides,
  };
}

function redirectPayload(href: string): {
  id: string;
  _links: { redirect: { href: string } };
} {
  return {
    id: "order-1",
    _links: {
      redirect: { href },
    },
  };
}

function tokenResponse(): Response {
  return Response.json({
    access_token: "test-token",
    token_type: "Bearer",
  });
}

function createOrderResponse(href: string, status = 200): Response {
  return Response.json(
    {
      id: "order-1",
      _links: {
        redirect: { href },
      },
    },
    { status },
  );
}

async function withBogEnv(
  values: Partial<Record<EnvKey, string>>,
  run: () => Promise<void> | void,
): Promise<void> {
  const previous = ENV_KEYS.map(
    (key) => [key, process.env[key]] as const,
  );

  for (const key of ENV_KEYS) {
    const next = values[key];

    if (next === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = next;
    }
  }

  globalThis.fetch = disabledFetch;

  try {
    await run();
  } finally {
    globalThis.fetch = disabledFetch;

    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function expectBogError(
  error: unknown,
  kind: BogErrorKind,
  message: string,
): void {
  assert.ok(error instanceof BogError);
  assert.equal(error.kind, kind);
  assert.equal(error.message, message);
  assert.equal(error.message.includes("sandbox-secret"), false);
  assert.equal(error.message.includes("production-secret"), false);
  assert.equal(error.message.includes("test-token"), false);
}

const sandboxEnv = {
  BOG_ENVIRONMENT: "sandbox",
  BOG_CREDENTIAL_ENVIRONMENT: "sandbox",
  BOG_CLIENT_ID: "sandbox-client",
  BOG_CLIENT_SECRET: "sandbox-secret",
} as const;

const productionEnv = {
  BOG_ENVIRONMENT: "production",
  BOG_CREDENTIAL_ENVIRONMENT: "production",
  BOG_CLIENT_ID: "production-client",
  BOG_CLIENT_SECRET: "production-secret",
} as const;

const body = buildCreateOrderBody(orderInput());
assert.equal(Object.hasOwn(body, "ttl"), false);
assert.equal(body.callback_url, "https://shop.example/api/payments/bog/callback");
assert.equal(body.external_order_id, "order-1");
assert.deepEqual(body.purchase_units, {
  currency: "GEL",
  total_amount: 10,
  basket: [
    {
      product_id: "sku-1",
      quantity: 2,
      unit_price: 5,
      description: "Blade",
    },
  ],
});

assert.throws(
  () =>
    buildCreateOrderBody(
      orderInput({
        purchase_units: {
          currency: "GEL",
          total_amount: 9,
          basket: [
            {
              product_id: "sku-1",
              quantity: 2,
              unit_price: 5,
            },
          ],
        },
      }),
    ),
  (error: unknown) => {
    expectBogError(
      error,
      "malformed",
      "BOG create-order purchase_units.total_amount is invalid.",
    );
    return true;
  },
);

assert.equal(buildCreateOrderHeaders("test-token", KEY)["Idempotency-Key"], KEY);
assert.equal(
  buildCreateOrderHeaders("test-token", KEY_UPPER)["Idempotency-Key"],
  KEY_UPPER,
);
assert.throws(
  () => buildCreateOrderHeaders("test-token", "550e8400-e29b-11d4-a716-446655440000"),
  (error: unknown) => {
    expectBogError(error, "malformed", "BOG create-order idempotencyKey is invalid.");
    return true;
  },
);
assert.throws(
  () => buildCreateOrderHeaders("test-token", "not-a-uuid"),
  (error: unknown) => {
    expectBogError(error, "malformed", "BOG create-order idempotencyKey is invalid.");
    return true;
  },
);

assert.equal(buildCreateOrderBody(orderInput({ ttl: 2 })).ttl, 2);
assert.equal(buildCreateOrderBody(orderInput({ ttl: 1440 })).ttl, 1440);

for (const ttl of [1, 1441, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
  assert.throws(
    () => buildCreateOrderBody(orderInput({ ttl })),
    (error: unknown) => {
      expectBogError(error, "malformed", "BOG create-order ttl is invalid.");
      return true;
    },
  );
}

async function main(): Promise<void> {
await withBogEnv(sandboxEnv, () => {
  assert.equal(
    readCreateOrderResult(redirectPayload(SANDBOX_REDIRECT)).redirectUrl,
    SANDBOX_REDIRECT,
  );
  assert.throws(
    () => readCreateOrderResult(redirectPayload(PRODUCTION_REDIRECT)),
    (error: unknown) => {
      expectBogError(
        error,
        "malformed",
        "BOG create-order returned an unexpected response.",
      );
      return true;
    },
  );
  assert.throws(
    () => readCreateOrderResult(redirectPayload("https://evil.example/pay")),
    (error: unknown) => {
      expectBogError(
        error,
        "malformed",
        "BOG create-order returned an unexpected response.",
      );
      return true;
    },
  );
  assert.throws(
    () => readCreateOrderResult({ id: "order-1" }),
    (error: unknown) => {
      expectBogError(
        error,
        "malformed",
        "BOG create-order returned an unexpected response.",
      );
      return true;
    },
  );
});

await withBogEnv(productionEnv, () => {
  assert.equal(
    readCreateOrderResult(redirectPayload(PRODUCTION_REDIRECT)).redirectUrl,
    PRODUCTION_REDIRECT,
  );
  assert.throws(
    () => readCreateOrderResult(redirectPayload(SANDBOX_REDIRECT)),
    (error: unknown) => {
      expectBogError(
        error,
        "malformed",
        "BOG create-order returned an unexpected response.",
      );
      return true;
    },
  );
});

await withBogEnv({}, () => {
  assert.throws(
    () => readCreateOrderResult(redirectPayload(PRODUCTION_REDIRECT)),
    (error: unknown) => {
      expectBogError(error, "configuration", "BOG_ENVIRONMENT is not configured.");
      return true;
    },
  );
});

await withBogEnv(
  {
    BOG_ENVIRONMENT: "live",
    BOG_CREDENTIAL_ENVIRONMENT: "sandbox",
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(error, "configuration", "BOG_ENVIRONMENT is invalid.");
        return true;
      },
    );
  },
);

await withBogEnv(
  {
    BOG_ENVIRONMENT: "sandbox",
    BOG_CREDENTIAL_ENVIRONMENT: "production",
    BOG_CLIENT_ID: "sandbox-client",
    BOG_CLIENT_SECRET: "sandbox-secret",
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(
          error,
          "configuration",
          "BOG_ENVIRONMENT does not match BOG_CREDENTIAL_ENVIRONMENT.",
        );
        return true;
      },
    );
  },
);

type MockCall = {
  url: string;
  body: string;
  idempotencyKey?: string;
  bearer?: string;
};

async function withMockedCreateOrder(
  env: typeof sandboxEnv | typeof productionEnv,
  respond: (url: string) => Response | Promise<Response>,
  run: (calls: MockCall[]) => Promise<void>,
): Promise<void> {
  await withBogEnv(env, async () => {
    const calls: MockCall[] = [];

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      const authorization = headers?.Authorization;
      calls.push({
        url,
        body: typeof init?.body === "string" ? init.body : "",
        idempotencyKey: headers?.["Idempotency-Key"],
        bearer: authorization?.startsWith("Bearer ") ? authorization : undefined,
      });
      return respond(url);
    };

    await run(calls);
  });
}

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    if (url === SANDBOX_CREATE_ORDER_URL) {
      return createOrderResponse(SANDBOX_REDIRECT);
    }

    throw new Error("unexpected URL");
  },
  async (calls) => {
    const result = await createBogOrder(orderInput());
    assert.equal(result.orderId, "order-1");
    assert.equal(result.redirectUrl, SANDBOX_REDIRECT);
    assert.deepEqual(
      calls.map((call) => call.url),
      [SANDBOX_OAUTH_URL, SANDBOX_CREATE_ORDER_URL],
    );
    const payload = JSON.parse(calls[1].body) as Record<string, unknown>;
    assert.equal(Object.hasOwn(payload, "ttl"), false);
    assert.equal(calls[1].body.includes("sandbox-secret"), false);
    assert.equal(calls[1].bearer, "Bearer test-token");
  },
);

await withMockedCreateOrder(
  productionEnv,
  (url) => {
    if (url === PRODUCTION_OAUTH_URL) {
      return tokenResponse();
    }

    if (url === PRODUCTION_CREATE_ORDER_URL) {
      return createOrderResponse(PRODUCTION_REDIRECT);
    }

    throw new Error("unexpected URL");
  },
  async (calls) => {
    const result = await createBogOrder(orderInput({ ttl: 15 }));
    assert.equal(result.redirectUrl, PRODUCTION_REDIRECT);
    assert.equal(calls[1].idempotencyKey, KEY);
    assert.equal(calls[1].bearer, "Bearer test-token");
    const payload = JSON.parse(calls[1].body) as { ttl?: number };
    assert.equal(payload.ttl, 15);
  },
);

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    return new Response(null, { status: 401 });
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(error, "authentication", "BOG create-order request failed.");
        assert.ok(error instanceof BogError);
        assert.equal(error.status, 401);
        return true;
      },
    );
  },
);

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    return new Response(null, { status: 500 });
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(error, "network", "BOG create-order request failed.");
        assert.ok(error instanceof BogError);
        assert.equal(error.status, 500);
        return true;
      },
    );
  },
);

const ATTEMPT_CORRELATION = bogCreateOrderAttemptCorrelation(KEY);
const UNCONFIRMED_REQUEST_ID = "550e8400-e29b-41d4-a716-446655440099";

assert.equal(ATTEMPT_CORRELATION.length, 16);
assert.equal(ATTEMPT_CORRELATION.includes(KEY), false);
assert.equal(
  matchDocumentedCreateOrderMessage("callback host is not registered"),
  null,
);
assert.equal(
  matchDocumentedCreateOrderMessage(
    "exact documented text",
    new Map([["exact documented text", "invalid_callback"]]),
  ),
  "invalid_callback",
);
assert.equal(
  matchDocumentedCreateOrderMessage(
    "exact documented text",
    new Map([["exact documented text", "Bad Request"]]),
  ),
  null,
);

const CREATE_ORDER_LEAKS = [
  "https://shop.example/api/payments/bog/callback",
  "CUSTOMER_SHOULD_NOT_LEAK",
  "RAW_BODY_SHOULD_NOT_LEAK",
  "LEAK_PREFIX_SHOULD_NOT_LEAK",
  "TAIL_SHOULD_NOT_LEAK",
  "test-token",
  "sandbox-secret",
  "order-1",
  UNCONFIRMED_REQUEST_ID,
  "socket closed",
  "socket down",
  KEY,
];

function assertCreateOrderLogHasNoLeaks(log: unknown): void {
  const serialized = JSON.stringify(log);

  for (const leak of CREATE_ORDER_LEAKS) {
    assert.equal(serialized.includes(leak), false);
  }
}

async function captureCreateOrderFailure(
  response: Response,
): Promise<{ error: unknown; log: unknown; idempotencyKey: string | undefined }> {
  let error: unknown;
  let log: unknown;
  let idempotencyKey: string | undefined;
  const originalConsoleError = console.error;
  console.error = (message: unknown, details: unknown) => {
    if (message === "BOG create-order request failed") {
      log = details;
    }
  };

  try {
    await withMockedCreateOrder(
      sandboxEnv,
      (url) => {
        if (url === SANDBOX_OAUTH_URL) {
          return tokenResponse();
        }

        return response;
      },
      async (calls) => {
        await assert.rejects(
          () => createBogOrder(orderInput()),
          (caught: unknown) => {
            error = caught;
            return true;
          },
        );
        idempotencyKey = calls[1]?.idempotencyKey;
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  return { error, log, idempotencyKey };
}

const safeFailure = await captureCreateOrderFailure(
  Response.json(
    {
      error: "Bad Request",
      message:
        "https://shop.example/api/payments/bog/callback CUSTOMER_SHOULD_NOT_LEAK order-1",
      access_token: "test-token",
      callback_url: "https://shop.example/api/payments/bog/callback",
      errors: [
        {
          field: "purchase_units.basket[0].unit_price",
          code: "invalid_amount",
          message: "RAW_BODY_SHOULD_NOT_LEAK",
        },
      ],
    },
    { status: 400 },
  ),
);
expectBogError(safeFailure.error, "network", "BOG create-order request failed.");
assert.ok(safeFailure.error instanceof BogError);
assert.equal(safeFailure.error.status, 400);
assert.equal(readBankOrderDispatch(safeFailure.error), "uncertain");
assert.equal(safeFailure.idempotencyKey, KEY);
assert.deepEqual(safeFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "application/json",
  bodyBytes: Buffer.byteLength(JSON.stringify({
    error: "Bad Request",
    message:
      "https://shop.example/api/payments/bog/callback CUSTOMER_SHOULD_NOT_LEAK order-1",
    access_token: "test-token",
    callback_url: "https://shop.example/api/payments/bog/callback",
    errors: [
      {
        field: "purchase_units.basket[0].unit_price",
        code: "invalid_amount",
        message: "RAW_BODY_SHOULD_NOT_LEAK",
      },
    ],
  })),
  truncated: false,
  responseType: "json_object",
  createOrderError: "invalid_amount",
  field: "purchase_units.basket[0].unit_price",
  messagePresent: true,
  reason: "unknown_reason",
  providerCode: "Bad Request",
  providerMessage: "withheld",
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assertCreateOrderLogHasNoLeaks(safeFailure.log);

const unsafeFailure = await captureCreateOrderFailure(
  Response.json(
    {
      error: "CUSTOMER_SHOULD_NOT_LEAK",
      message: "https://shop.example/api/payments/bog/callback",
      field: "customer_email",
    },
    { status: 400 },
  ),
);
expectBogError(unsafeFailure.error, "network", "BOG create-order request failed.");
assert.ok(unsafeFailure.error instanceof BogError);
assert.equal(unsafeFailure.error.status, 400);
assert.equal(readBankOrderDispatch(unsafeFailure.error), "uncertain");
assert.deepEqual(unsafeFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "application/json",
  bodyBytes: Buffer.byteLength(JSON.stringify({
    error: "CUSTOMER_SHOULD_NOT_LEAK",
    message: "https://shop.example/api/payments/bog/callback",
    field: "customer_email",
  })),
  truncated: false,
  responseType: "json_object",
  createOrderError: "unknown_create_order_error",
  messagePresent: true,
  reason: "unknown_reason",
  providerMessage: "[redacted]",
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assert.equal(
  JSON.stringify(unsafeFailure.log).includes("customer_email"),
  false,
);
assert.equal(
  Object.hasOwn(unsafeFailure.log as object, "providerCode"),
  false,
);
assertCreateOrderLogHasNoLeaks(unsafeFailure.log);

const unreadableFailure = await captureCreateOrderFailure(
  new Response("RAW_BODY_SHOULD_NOT_LEAK", {
    status: 400,
    headers: { "Content-Type": "text/plain" },
  }),
);
expectBogError(
  unreadableFailure.error,
  "network",
  "BOG create-order request failed.",
);
assert.ok(unreadableFailure.error instanceof BogError);
assert.equal(unreadableFailure.error.status, 400);
assert.equal(readBankOrderDispatch(unreadableFailure.error), "uncertain");
assert.deepEqual(unreadableFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "text/plain",
  bodyBytes: Buffer.byteLength("RAW_BODY_SHOULD_NOT_LEAK"),
  truncated: false,
  responseType: "text",
  createOrderError: "unknown_create_order_error",
  messagePresent: false,
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assertCreateOrderLogHasNoLeaks(unreadableFailure.log);

const emptyFailure = await captureCreateOrderFailure(
  new Response(null, { status: 400 }),
);
assert.deepEqual(emptyFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "absent",
  bodyBytes: 0,
  truncated: false,
  responseType: "empty",
  createOrderError: "unknown_create_order_error",
  messagePresent: false,
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assert.equal(readBankOrderDispatch(emptyFailure.error), "uncertain");

const htmlFailure = await captureCreateOrderFailure(
  new Response("<html>CUSTOMER_SHOULD_NOT_LEAK</html>", {
    status: 400,
    headers: { "content-type": "text/html; charset=utf-8" },
  }),
);
assert.deepEqual(htmlFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "text/html",
  bodyBytes: Buffer.byteLength("<html>CUSTOMER_SHOULD_NOT_LEAK</html>"),
  truncated: false,
  responseType: "html",
  createOrderError: "unknown_create_order_error",
  messagePresent: false,
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assertCreateOrderLogHasNoLeaks(htmlFailure.log);

const numericCodeFailure = await captureCreateOrderFailure(
  Response.json({ code: 100 }, { status: 400 }),
);
assert.equal(
  (numericCodeFailure.log as { createOrderError?: string }).createOrderError,
  "100",
);
assert.equal(
  (numericCodeFailure.log as { messagePresent?: boolean }).messagePresent,
  false,
);
assert.equal(
  (numericCodeFailure.log as { providerCode?: string }).providerCode,
  "100",
);

const stringNumericCodeFailure = await captureCreateOrderFailure(
  Response.json({ error: "100" }, { status: 400 }),
);
assert.equal(
  (stringNumericCodeFailure.log as { createOrderError?: string }).createOrderError,
  "unknown_create_order_error",
);
assert.equal(
  Object.hasOwn(stringNumericCodeFailure.log as object, "providerCode"),
  false,
);

const messageOnlyFailure = await captureCreateOrderFailure(
  Response.json(
    { message: "callback host is not registered" },
    { status: 400 },
  ),
);
assert.deepEqual(messageOnlyFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "application/json",
  bodyBytes: Buffer.byteLength(JSON.stringify({
    message: "callback host is not registered",
  })),
  truncated: false,
  responseType: "json_object",
  createOrderError: "unknown_create_order_error",
  messagePresent: true,
  reason: "unknown_reason",
  providerMessage: "callback host is not registered",
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assertCreateOrderLogHasNoLeaks(messageOnlyFailure.log);

const longMessage = "m".repeat(201);
const longMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: longMessage }, { status: 400 }),
);
assert.equal(
  (longMessageFailure.log as { messagePresent?: boolean }).messagePresent,
  true,
);
assert.equal(
  (longMessageFailure.log as { reason?: string }).reason,
  "unknown_reason",
);
assert.equal(
  (longMessageFailure.log as { providerMessage?: string }).providerMessage,
  "m".repeat(80),
);
assert.equal(JSON.stringify(longMessageFailure.log).includes("m".repeat(81)), false);

const oversized = `LEAK_PREFIX_SHOULD_NOT_LEAK${"x".repeat(
  BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES,
)}TAIL_SHOULD_NOT_LEAK`;
const oversizedFailure = await captureCreateOrderFailure(
  new Response(oversized, {
    status: 400,
    headers: { "content-type": "text/plain" },
  }),
);
assert.deepEqual(oversizedFailure.log, {
  operation: "bog_create_order",
  environment: "sandbox",
  failure: "http_response",
  status: 400,
  contentType: "text/plain",
  bodyBytes: BOG_CREATE_ORDER_DIAGNOSTIC_BODY_BYTES,
  truncated: true,
  responseType: "text",
  createOrderError: "unknown_create_order_error",
  messagePresent: false,
  attemptCorrelation: ATTEMPT_CORRELATION,
});
assertCreateOrderLogHasNoLeaks(oversizedFailure.log);

const headerFailure = await captureCreateOrderFailure(
  Response.json(
    { code: "invalid_amount" },
    {
      status: 400,
      headers: {
        "x-request-id": UNCONFIRMED_REQUEST_ID,
      },
    },
  ),
);
assert.equal(
  Object.hasOwn(headerFailure.log as object, "requestId"),
  false,
);
assert.equal(
  (headerFailure.log as { createOrderError?: string }).createOrderError,
  "invalid_amount",
);
assert.equal(
  (headerFailure.log as { providerCode?: string }).providerCode,
  "invalid_amount",
);
assertCreateOrderLogHasNoLeaks(headerFailure.log);

const phraseCodeFailure = await captureCreateOrderFailure(
  Response.json({ error: "Bad Request" }, { status: 400 }),
);
assert.equal(
  (phraseCodeFailure.log as { createOrderError?: string }).createOrderError,
  "unknown_create_order_error",
);
assert.equal(
  (phraseCodeFailure.log as { providerCode?: string }).providerCode,
  "Bad Request",
);
assert.equal(readBankOrderDispatch(phraseCodeFailure.error), "uncertain");

for (const error of ["bad/request", "user@host", "note: one", "100"]) {
  const rejectedCodeFailure = await captureCreateOrderFailure(
    Response.json({ error }, { status: 400 }),
  );
  assert.equal(
    Object.hasOwn(rejectedCodeFailure.log as object, "providerCode"),
    false,
    error,
  );
  assertCreateOrderLogHasNoLeaks(rejectedCodeFailure.log);
}

const georgianMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: "ვალუტა არასწორია" }, { status: 400 }),
);
assert.equal(
  (georgianMessageFailure.log as { providerMessage?: string }).providerMessage,
  "ვალუტა არასწორია",
);

const emailMessageFailure = await captureCreateOrderFailure(
  Response.json(
    { message: "Payment for user@example.com failed" },
    { status: 400 },
  ),
);
assert.equal(
  (emailMessageFailure.log as { providerMessage?: string }).providerMessage,
  "Payment for [redacted] failed",
);
assert.equal(
  JSON.stringify(emailMessageFailure.log).includes("user@example.com"),
  false,
);

const uuidMessageFailure = await captureCreateOrderFailure(
  Response.json(
    { message: `Reference ${UNCONFIRMED_REQUEST_ID} is unknown` },
    { status: 400 },
  ),
);
assert.equal(
  (uuidMessageFailure.log as { providerMessage?: string }).providerMessage,
  "Reference [redacted] is unknown",
);
assertCreateOrderLogHasNoLeaks(uuidMessageFailure.log);

const bearerMessageFailure = await captureCreateOrderFailure(
  Response.json(
    { message: "Bearer test-token rejected" },
    { status: 400 },
  ),
);
assert.equal(
  (bearerMessageFailure.log as { providerMessage?: string }).providerMessage,
  "[redacted] rejected",
);
assertCreateOrderLogHasNoLeaks(bearerMessageFailure.log);

const longDigitMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: "Reference 123456 failed" }, { status: 400 }),
);
assert.equal(
  (longDigitMessageFailure.log as { providerMessage?: string }).providerMessage,
  "Reference [redacted] failed",
);
assert.equal(
  JSON.stringify(longDigitMessageFailure.log).includes("123456"),
  false,
);

const shortDigitMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: "Code 12345 is short" }, { status: 400 }),
);
assert.equal(
  (shortDigitMessageFailure.log as { providerMessage?: string }).providerMessage,
  "Code 12345 is short",
);

const newlineMessage = "callback host is not registered\nmore";
const newlineMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: newlineMessage }, { status: 400 }),
);
assert.equal(
  (newlineMessageFailure.log as { providerMessage?: string }).providerMessage,
  "withheld",
);
assert.equal(JSON.stringify(newlineMessageFailure.log).includes(newlineMessage), false);
assert.equal(
  JSON.stringify(newlineMessageFailure.log).includes("is not registered"),
  false,
);

const controlMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: "bad\u0000request" }, { status: 400 }),
);
assert.equal(
  (controlMessageFailure.log as { providerMessage?: string }).providerMessage,
  "withheld",
);
assert.equal(JSON.stringify(controlMessageFailure.log).includes("bad\u0000request"), false);

const suspiciousMessageFailure = await captureCreateOrderFailure(
  Response.json({ message: "invalid_callback_url" }, { status: 400 }),
);
assert.equal(
  (suspiciousMessageFailure.log as { providerMessage?: string }).providerMessage,
  "withheld",
);
assert.equal(
  JSON.stringify(suspiciousMessageFailure.log).includes("invalid_callback_url"),
  false,
);

const leftoverAtFailure = await captureCreateOrderFailure(
  Response.json({ message: "mailbox @ home" }, { status: 400 }),
);
assert.equal(
  (leftoverAtFailure.log as { providerMessage?: string }).providerMessage,
  "withheld",
);
assert.equal(JSON.stringify(leftoverAtFailure.log).includes("@"), false);

const wwwMessageFailure = await captureCreateOrderFailure(
  Response.json(
    { message: "see www.shop.example/path today" },
    { status: 400 },
  ),
);
assert.equal(
  (wwwMessageFailure.log as { providerMessage?: string }).providerMessage,
  "see [redacted] today",
);
assert.equal(
  JSON.stringify(wwwMessageFailure.log).includes("www.shop.example"),
  false,
);

const secretUrl = "https://shop.example/api/payments/bog/callback";
const filteredBeforeTruncate = await captureCreateOrderFailure(
  Response.json(
    { message: `${secretUrl} ${"a".repeat(100)}` },
    { status: 400 },
  ),
);
assert.equal(
  (filteredBeforeTruncate.log as { providerMessage?: string }).providerMessage,
  `[redacted] ${"a".repeat(69)}`,
);
assertCreateOrderLogHasNoLeaks(filteredBeforeTruncate.log);

const cutRedaction = `${"a".repeat(75)} ${secretUrl}`;
const cutRedactionFailure = await captureCreateOrderFailure(
  Response.json({ message: cutRedaction }, { status: 400 }),
);
assert.equal(
  (cutRedactionFailure.log as { providerMessage?: string }).providerMessage,
  "withheld",
);
assert.equal(JSON.stringify(cutRedactionFailure.log).includes(secretUrl), false);
assert.equal(JSON.stringify(cutRedactionFailure.log).includes("[red"), false);
assert.equal(JSON.stringify(cutRedactionFailure.log).includes("a".repeat(75)), false);

{
  let transportLog: unknown;
  const originalConsoleError = console.error;
  console.error = (message: unknown, details: unknown) => {
    if (message === "BOG create-order request failed") {
      transportLog = details;
    }
  };

  try {
    await withMockedCreateOrder(
      sandboxEnv,
      (url) => {
        if (url === SANDBOX_OAUTH_URL) {
          return tokenResponse();
        }

        throw new Error("socket closed");
      },
      async () => {
        await assert.rejects(
          () => createBogOrder(orderInput()),
          (error: unknown) => {
            expectBogError(error, "network", "BOG create-order request failed.");
            assert.equal(error instanceof BogError && error.status, undefined);
            assert.equal(readBankOrderDispatch(error), "uncertain");
            return true;
          },
        );
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  assert.deepEqual(transportLog, {
    operation: "bog_create_order",
    environment: "sandbox",
    failure: "transport_error",
    contentType: "absent",
    bodyBytes: 0,
    truncated: false,
    responseType: "none",
    createOrderError: "unknown_create_order_error",
    messagePresent: false,
    attemptCorrelation: ATTEMPT_CORRELATION,
  });
  assert.equal(Object.hasOwn(transportLog as object, "status"), false);
  assertCreateOrderLogHasNoLeaks(transportLog);
}

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    return new Response("{", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(error, "malformed", "BOG returned a malformed response.");
        return true;
      },
    );
  },
);

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    return Response.json({ id: "order-1" });
  },
  async () => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(
          error,
          "malformed",
          "BOG create-order returned an unexpected response.",
        );
        return true;
      },
    );
  },
);

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return Response.json({ error: "invalid_client" }, { status: 400 });
    }

    throw new Error("create order must not be called");
  },
  async (calls) => {
    await assert.rejects(
      () => createBogOrder(orderInput()),
      (error: unknown) => {
        expectBogError(error, "authentication", "BOG authentication failed.");
        assert.equal(readBankOrderDispatch(error), "unsent");
        return true;
      },
    );
    assert.deepEqual(
      calls.map((call) => call.url),
      [SANDBOX_OAUTH_URL],
    );
  },
);

await withMockedCreateOrder(
  sandboxEnv,
  (url) => {
    if (url === SANDBOX_OAUTH_URL) {
      return tokenResponse();
    }

    throw new Error("create order must not be called");
  },
  async (calls) => {
    await assert.rejects(
      () =>
        createBogOrder(orderInput(), {
          beforeCreateOrder: async () => {
            throw new BogCreateOrderAttemptNotDeployed();
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof BogCreateOrderAttemptNotDeployed);
        assert.equal(readBankOrderDispatch(error), "uncertain");
        return true;
      },
    );
    assert.deepEqual(
      calls.map((call) => call.url),
      [SANDBOX_OAUTH_URL],
    );
  },
);

{
  let transportLog: unknown;
  const originalConsoleError = console.error;
  console.error = (message: unknown, details: unknown) => {
    if (message === "BOG create-order request failed") {
      transportLog = details;
    }
  };

  try {
    await withMockedCreateOrder(
      sandboxEnv,
      (url) => {
        if (url === SANDBOX_OAUTH_URL) {
          return tokenResponse();
        }

        throw new Error("socket down");
      },
      async () => {
        await assert.rejects(
          () => createBogOrder(orderInput()),
          (error: unknown) => {
            expectBogError(error, "network", "BOG create-order request failed.");
            assert.equal(readBankOrderDispatch(error), "uncertain");
            return true;
          },
        );
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(
    (transportLog as { failure?: string }).failure,
    "transport_error",
  );
  assertCreateOrderLogHasNoLeaks(transportLog);
}
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = realFetch;
  });
