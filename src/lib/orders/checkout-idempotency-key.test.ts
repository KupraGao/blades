import assert from "node:assert/strict";

import {
  assertCheckoutIdempotencyKey,
  canonicalCheckoutIdempotencyIdentity,
  clearCheckoutIdempotencyAttempt,
  clearMatchingCheckoutIdempotencyAttempt,
  continuationIdentity,
  createCheckoutIdempotencyKey,
  readStoredCheckoutAttempt,
  clearCheckoutHoldKey,
  clearReleasedCheckoutClientState,
  resolveCheckoutHoldKey,
  resolveCheckoutIdempotencyKey,
  type CheckoutIdempotencyIdentity,
  type CheckoutIdempotencyStorage,
} from "./checkout-idempotency-key";
import { buildCreateCheckoutOrderArgs } from "./create-checkout-order-record";
import { localizeStorefrontMessage } from "../i18n/localize-storefront-message";
import { quoteSelectionKey } from "./quote-checkout-display";
import { en } from "../../dictionaries/en";
import { ka } from "../../dictionaries/ka";

const KEY_A = "550e8400-e29b-41d4-a716-446655440000";
const KEY_B = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const KEY_C = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function memoryStorage(): CheckoutIdempotencyStorage & { snapshot: Map<string, string> } {
  const snapshot = new Map<string, string>();
  return {
    snapshot,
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
    customerName: " ანა ",
    customerPhone: "599123456",
    customerEmail: " ana@example.com ",
    customerAddress: "თბილისი",
    fulfillmentMethod: "delivery",
    paymentMethod: "online",
    items: [
      { productId: "product-2", quantity: 1 },
      { productId: "product-1", quantity: 2 },
    ],
    ...overrides,
  };
}

function keysFrom(createKey: () => string) {
  const issued: string[] = [];
  return {
    issued,
    createKey: () => {
      const key = createKey();
      issued.push(key);
      return key;
    },
  };
}

const storage = memoryStorage();
const firstFactory = keysFrom(() => KEY_A);
const firstKey = resolveCheckoutIdempotencyKey(
  storage,
  identity(),
  firstFactory.createKey,
);
assert.equal(firstKey, KEY_A);
assert.equal(firstFactory.issued.length, 1);

const secondFactory = keysFrom(() => KEY_B);
const secondKey = resolveCheckoutIdempotencyKey(
  storage,
  identity(),
  secondFactory.createKey,
);
assert.equal(secondKey, KEY_A);
assert.equal(secondFactory.issued.length, 0);

const refreshedStorage = storage;
const refreshedKey = resolveCheckoutIdempotencyKey(
  refreshedStorage,
  identity({
    customerName: "ანა",
    customerEmail: "ana@example.com",
    items: [
      { productId: "product-1", quantity: 2 },
      { productId: "product-2", quantity: 1 },
    ],
  }),
  () => KEY_C,
);
assert.equal(refreshedKey, KEY_A);

const changedKey = resolveCheckoutIdempotencyKey(
  storage,
  identity({ customerPhone: "599000111" }),
  () => KEY_B,
);
assert.equal(changedKey, KEY_B);
assert.notEqual(changedKey, KEY_A);

const cartChangedKey = resolveCheckoutIdempotencyKey(
  storage,
  identity({
    customerPhone: "599000111",
    items: [{ productId: "product-1", quantity: 3 }],
  }),
  () => KEY_C,
);
assert.equal(cartChangedKey, KEY_C);

resolveCheckoutIdempotencyKey(storage, identity(), () => KEY_A);
const lostResponseKey = resolveCheckoutIdempotencyKey(
  storage,
  identity(),
  () => KEY_B,
);
assert.equal(lostResponseKey, KEY_A);

const repeatedArgs = [0, 1].map(() =>
  buildCreateCheckoutOrderArgs({
    customerName: "ანა",
    customerPhone: "599123456",
    fulfillmentMethod: "delivery",
    paymentMethod: "online",
    userId: null,
    idempotencyKey: lostResponseKey,
    items: [{ productId: "product-1", quantity: 2 }],
  }),
);
assert.equal(repeatedArgs[0].p_idempotency_key, repeatedArgs[1].p_idempotency_key);
assert.equal(repeatedArgs[0].p_user_id, null);
assert.equal("p_idempotency_fingerprint" in repeatedArgs[0], false);

clearCheckoutIdempotencyAttempt(storage);
const afterSuccess = resolveCheckoutIdempotencyKey(
  storage,
  identity(),
  () => KEY_C,
);
assert.equal(afterSuccess, KEY_C);

const matchingStorage = memoryStorage();
resolveCheckoutIdempotencyKey(matchingStorage, identity(), () => KEY_A);
assert.equal(clearMatchingCheckoutIdempotencyAttempt(matchingStorage, KEY_B), false);
assert.equal(readStoredCheckoutAttempt(matchingStorage)?.key, KEY_A);
assert.equal(clearMatchingCheckoutIdempotencyAttempt(matchingStorage, KEY_A), true);
assert.equal(readStoredCheckoutAttempt(matchingStorage), null);
const independentPurchase = resolveCheckoutIdempotencyKey(
  matchingStorage,
  identity(),
  () => KEY_C,
);
assert.equal(independentPurchase, KEY_C);
assert.notEqual(independentPurchase, KEY_A);

assert.equal(assertCheckoutIdempotencyKey(KEY_A.toUpperCase()), KEY_A);
assert.throws(
  () => assertCheckoutIdempotencyKey("00000000-0000-0000-0000-000000000000"),
  { message: "orderErrorInvalidIdempotencyKey" },
);
assert.throws(
  () => assertCheckoutIdempotencyKey("550e8400-e29b-11d4-a716-446655440000"),
  { message: "orderErrorInvalidIdempotencyKey" },
);

const generated = createCheckoutIdempotencyKey();
assert.equal(assertCheckoutIdempotencyKey(generated), generated);

assert.equal(
  canonicalCheckoutIdempotencyIdentity(identity()),
  canonicalCheckoutIdempotencyIdentity(
    identity({
      items: [
        { productId: "product-1", quantity: 1 },
        { productId: "product-1", quantity: 1 },
        { productId: "product-2", quantity: 1 },
      ],
    }),
  ),
);

assert.equal(
  localizeStorefrontMessage("orderErrorIdempotencyConflict", ka).includes("განაახლეთ"),
  true,
);
assert.equal(
  localizeStorefrontMessage("orderErrorInvalidIdempotencyKey", en).includes("invalid"),
  true,
);
assert.equal(
  localizeStorefrontMessage("orderErrorIdempotencyUnavailable", ka).length > 0,
  true,
);

const storedAttempt = identity({
  customerName: "Guest Buyer",
  customerPhone: "555000111",
  customerEmail: "",
  customerAddress: "Rustaveli 1",
});
const storedIdentity = canonicalCheckoutIdempotencyIdentity(storedAttempt);
const profilePrefill = {
  fullName: "Profile Name",
  phone: "599111222",
  email: "profile@example.test",
  address: "",
};
const prefilledForm = identity({
  customerName: profilePrefill.fullName,
  customerPhone: profilePrefill.phone,
  customerEmail: profilePrefill.email,
  customerAddress: profilePrefill.address,
});

const continued = continuationIdentity({
  form: prefilledForm,
  storedIdentity,
  prefill: profilePrefill,
});
if (!continued) throw new Error("profile prefill must continue the stored payment");
assert.equal(canonicalCheckoutIdempotencyIdentity(continued), storedIdentity);
assert.equal(continued.customerName, "Guest Buyer");
assert.equal(continued.customerPhone, "555000111");
assert.equal(continued.customerEmail, "");
assert.equal(continued.customerAddress, "Rustaveli 1");

assert.equal(
  continuationIdentity({
    form: { ...prefilledForm, customerPhone: "599111223" },
    storedIdentity,
    prefill: profilePrefill,
    edited: { fullName: false, phone: true, email: false, address: false },
  }),
  null,
);
assert.equal(
  continuationIdentity({
    form: {
      ...prefilledForm,
      items: [{ productId: "product-9", quantity: 1 }],
    },
    storedIdentity,
    prefill: profilePrefill,
  }),
  null,
);
assert.equal(
  continuationIdentity({
    form: { ...prefilledForm, fulfillmentMethod: "pickup", customerAddress: "" },
    storedIdentity,
    prefill: profilePrefill,
  }),
  null,
);
const exactContinuation = continuationIdentity({
  form: storedAttempt,
  storedIdentity,
});
if (!exactContinuation) throw new Error("matching identity must continue");
assert.equal(canonicalCheckoutIdempotencyIdentity(exactContinuation), storedIdentity);
assert.equal(
  continuationIdentity({ form: prefilledForm, storedIdentity }),
  null,
);

const methodDefaults = {
  fulfillmentMethod: "delivery",
  paymentMethod: "online",
};
const pickupAttempt = identity({
  customerName: "Guest Buyer",
  customerPhone: "555000111",
  customerEmail: "",
  customerAddress: "",
  fulfillmentMethod: "pickup",
  paymentMethod: "online",
});
const pickupStored = canonicalCheckoutIdempotencyIdentity(pickupAttempt);
const reloadedDefaults = identity({
  customerName: "Guest Buyer",
  customerPhone: "555000111",
  customerEmail: "",
  customerAddress: "",
  fulfillmentMethod: "delivery",
  paymentMethod: "online",
});
const restoredPickup = continuationIdentity({
  form: reloadedDefaults,
  storedIdentity: pickupStored,
  defaults: methodDefaults,
});
if (!restoredPickup) throw new Error("reload must restore the saved fulfillment method");
assert.equal(restoredPickup.fulfillmentMethod, "pickup");
assert.equal(restoredPickup.paymentMethod, "online");
assert.equal(canonicalCheckoutIdempotencyIdentity(restoredPickup), pickupStored);

const payAtPickupStored = canonicalCheckoutIdempotencyIdentity(
  identity({ ...pickupAttempt, paymentMethod: "pay_at_pickup" }),
);
const restoredPayment = continuationIdentity({
  form: reloadedDefaults,
  storedIdentity: payAtPickupStored,
  defaults: methodDefaults,
});
if (!restoredPayment) throw new Error("reload must restore the saved payment method");
assert.equal(restoredPayment.fulfillmentMethod, "pickup");
assert.equal(restoredPayment.paymentMethod, "pay_at_pickup");
assert.equal(canonicalCheckoutIdempotencyIdentity(restoredPayment), payAtPickupStored);

assert.equal(
  continuationIdentity({
    form: reloadedDefaults,
    storedIdentity: pickupStored,
    defaults: methodDefaults,
    edited: {
      fullName: false,
      phone: false,
      email: false,
      address: false,
      fulfillment: true,
    },
  }),
  null,
);
assert.equal(
  continuationIdentity({
    form: reloadedDefaults,
    storedIdentity: payAtPickupStored,
    defaults: methodDefaults,
    edited: {
      fullName: false,
      phone: false,
      email: false,
      address: false,
      payment: true,
    },
  }),
  null,
);
assert.equal(
  continuationIdentity({
    form: {
      ...reloadedDefaults,
      items: [{ productId: "product-9", quantity: 1 }],
    },
    storedIdentity: pickupStored,
    defaults: methodDefaults,
  }),
  null,
);

const emptyReload = identity({
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  customerAddress: "",
});
const restoredEmpty = continuationIdentity({
  form: emptyReload,
  storedIdentity: pickupStored,
  defaults: methodDefaults,
});
if (!restoredEmpty) throw new Error("system defaults must restore the stored attempt");
assert.equal(restoredEmpty.customerName, "Guest Buyer");
assert.equal(restoredEmpty.customerPhone, "555000111");
assert.equal(restoredEmpty.fulfillmentMethod, "pickup");
assert.equal(canonicalCheckoutIdempotencyIdentity(restoredEmpty), pickupStored);

const holdStorage = memoryStorage();
const itemsKeyA = quoteSelectionKey([
  { productId: "product-1", quantity: 1 },
  { productId: "product-2", quantity: 2 },
]);
const itemsKeyB = quoteSelectionKey([{ productId: "product-1", quantity: 2 }]);
const holdFactory = keysFrom(() => KEY_A);
const holdKey = resolveCheckoutHoldKey(holdStorage, itemsKeyA, holdFactory.createKey);
assert.equal(holdKey, KEY_A);
assert.equal(
  resolveCheckoutHoldKey(holdStorage, itemsKeyA, keysFrom(() => KEY_B).createKey),
  KEY_A,
);
const nextHold = resolveCheckoutHoldKey(
  holdStorage,
  itemsKeyB,
  keysFrom(() => KEY_C).createKey,
);
assert.equal(nextHold, KEY_C);

// Confirmed TTL release clears client state automatically — no manual wipe.
const cycleStorage = memoryStorage();
const cycleItems = quoteSelectionKey([{ productId: "product-1", quantity: 1 }]);
const cycleKey = resolveCheckoutHoldKey(cycleStorage, cycleItems, () => KEY_A);
assert.equal(cycleKey, KEY_A);
clearReleasedCheckoutClientState(cycleStorage, cycleKey);
const restarted = resolveCheckoutHoldKey(cycleStorage, cycleItems, () => KEY_B);
assert.equal(restarted, KEY_B);

// bank_active must keep the key so a second hold cannot be minted by accident.
const bankStorage = memoryStorage();
const bankKey = resolveCheckoutHoldKey(bankStorage, cycleItems, () => KEY_C);
assert.equal(bankKey, KEY_C);
// Simulate "do not clear on bank_active": key remains, resolve reuses it.
assert.equal(
  resolveCheckoutHoldKey(bankStorage, cycleItems, () => KEY_A),
  KEY_C,
);
clearCheckoutHoldKey(bankStorage);
assert.equal(
  resolveCheckoutHoldKey(bankStorage, cycleItems, () => KEY_A),
  KEY_A,
);
