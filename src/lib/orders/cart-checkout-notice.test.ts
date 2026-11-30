import assert from "node:assert/strict";

import {
  CART_CHECKOUT_NOTICE_KEY,
  clearCartCheckoutNotice,
  consumeCartCheckoutNotice,
  readCartCheckoutNotice,
  writeCartCheckoutNotice,
  type CartCheckoutNoticeStorage,
} from "./cart-checkout-notice";

function memoryStorage(): CartCheckoutNoticeStorage & {
  snapshot: Map<string, string>;
} {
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

const storage = memoryStorage();
writeCartCheckoutNotice(storage, "checkout_hold_expired");
assert.equal(storage.snapshot.has(CART_CHECKOUT_NOTICE_KEY), true);
assert.equal(readCartCheckoutNotice(storage), "checkout_hold_expired");
assert.equal(readCartCheckoutNotice(storage), "checkout_hold_expired");
clearCartCheckoutNotice(storage);
assert.equal(readCartCheckoutNotice(storage), null);

writeCartCheckoutNotice(storage, "checkout_hold_expired");
assert.equal(consumeCartCheckoutNotice(storage), "checkout_hold_expired");
assert.equal(consumeCartCheckoutNotice(storage), null);

writeCartCheckoutNotice(storage, "payment_redirect_unavailable");
assert.equal(
  consumeCartCheckoutNotice(storage),
  "payment_redirect_unavailable",
);

console.log("cart-checkout-notice.test.ts: ok");
