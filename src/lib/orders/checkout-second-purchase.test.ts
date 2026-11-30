import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  clearMatchingCheckoutIdempotencyAttempt,
  resolveCheckoutIdempotencyKey,
  type CheckoutIdempotencyIdentity,
  type CheckoutIdempotencyStorage,
} from "./checkout-idempotency-key";
import { resolveCheckoutPaymentNavigation } from "./checkout-payment-navigation";

const KEY_PAID = "550e8400-e29b-41d4-a716-446655440000";
const KEY_NEXT = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const KEY_OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function memoryStorage(): CheckoutIdempotencyStorage {
  const snapshot = new Map<string, string>();
  return {
    getItem: (key) => snapshot.get(key) ?? null,
    setItem: (key, value) => {
      snapshot.set(key, value);
    },
    removeItem: (key) => {
      snapshot.delete(key);
    },
  };
}

function identity(
  overrides: Partial<CheckoutIdempotencyIdentity> = {},
): CheckoutIdempotencyIdentity {
  return {
    customerName: "Test Buyer",
    customerPhone: "+995555000111",
    customerEmail: "checkout-buyer@blades.test",
    customerAddress: "",
    fulfillmentMethod: "pickup",
    paymentMethod: "online",
    items: [{ productId: "b10b11dd-ddcf-415c-8711-6c33bd2539bc", quantity: 1 }],
    ...overrides,
  };
}

const storage = memoryStorage();
const firstKey = resolveCheckoutIdempotencyKey(storage, identity(), () => KEY_PAID);
assert.equal(firstKey, KEY_PAID);

// Same identity before terminal clear reuses the key (first purchase replay).
assert.equal(
  resolveCheckoutIdempotencyKey(storage, identity(), () => KEY_NEXT),
  KEY_PAID,
);

// Terminal paid clears only the matching key.
assert.equal(clearMatchingCheckoutIdempotencyAttempt(storage, KEY_OTHER), false);
assert.equal(clearMatchingCheckoutIdempotencyAttempt(storage, KEY_PAID), true);

// Independent second purchase with the same product/contact gets a new key.
const secondKey = resolveCheckoutIdempotencyKey(storage, identity(), () => KEY_NEXT);
assert.equal(secondKey, KEY_NEXT);
assert.notEqual(secondKey, KEY_PAID);

// An old paid page holding KEY_PAID must not wipe the newer KEY_NEXT.
assert.equal(clearMatchingCheckoutIdempotencyAttempt(storage, KEY_PAID), false);
assert.equal(
  resolveCheckoutIdempotencyKey(storage, identity(), () => KEY_OTHER),
  KEY_NEXT,
);

assert.deepEqual(
  resolveCheckoutPaymentNavigation({
    paymentMethod: "online",
    paymentCompleted: true,
  }),
  { type: "success" },
);
assert.deepEqual(
  resolveCheckoutPaymentNavigation({
    paymentMethod: "online",
    showPaymentStatus: true,
  }),
  { type: "status" },
);

const createOrderSource = readFileSync(
  new URL("../../actions/orders/create-order.ts", import.meta.url),
  "utf8",
);
const paymentStatusSource = readFileSync(
  new URL("../../components/checkout/CheckoutPaymentStatusContent.tsx", import.meta.url),
  "utf8",
);
const successSource = readFileSync(
  new URL("../../components/checkout/CheckoutSuccessContent.tsx", import.meta.url),
  "utf8",
);
const checkoutSource = readFileSync(
  new URL("../../components/checkout/CheckoutPageContent.tsx", import.meta.url),
  "utf8",
);
const onlineSource = readFileSync(
  new URL("./online-checkout.ts", import.meta.url),
  "utf8",
);

assert.match(onlineSource, /readPaidLegacyCheckoutOrder/);
assert.match(createOrderSource, /paymentCompleted: true/);
assert.match(createOrderSource, /readPaidLegacyCheckoutOrder/);
const legacyBlockStart = createOrderSource.indexOf('if (started.kind === "legacy_order")');
const legacyPaidReturn = createOrderSource.indexOf("paymentCompleted: true", legacyBlockStart);
assert.ok(legacyBlockStart >= 0 && legacyPaidReturn > legacyBlockStart);
assert.match(paymentStatusSource, /clearMatchingCheckoutIdempotencyAttempt/);
assert.match(paymentStatusSource, /localStorage\.setItem\(key, "1"\)/);
assert.ok(
  paymentStatusSource.indexOf("localStorage.setItem(key, \"1\")")
    < paymentStatusSource.indexOf("removePurchasedQuantities(payment.purchasedLines)"),
);
assert.match(successSource, /clearMatchingCheckoutIdempotencyAttempt/);
assert.doesNotMatch(successSource, /removePurchasedQuantities|removeItemsByIds/);
assert.match(checkoutSource, /!created\.paymentCompleted/);
assert.match(checkoutSource, /clearMatchingCheckoutIdempotencyAttempt/);
