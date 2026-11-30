import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  clearReleasedCheckoutClientState,
  resolveCheckoutHoldKey,
  type CheckoutIdempotencyStorage,
} from "./checkout-idempotency-key";
import { quoteSelectionKey } from "./quote-checkout-display";
import {
  formatHoldCountdown,
  holdUiFromEnsureResult,
  remainingHoldMs,
  shouldRestartHoldAfterRelease,
} from "./checkout-selection-hold";

assert.equal(formatHoldCountdown(0), "00:00");
assert.equal(formatHoldCountdown(1_000), "00:01");
assert.equal(formatHoldCountdown(59_000), "00:59");
assert.equal(formatHoldCountdown(60_000), "01:00");
assert.equal(formatHoldCountdown(299_000), "04:59");
assert.equal(formatHoldCountdown(300_000), "05:00");

const now = Date.parse("2026-11-30T12:00:00.000Z");
assert.equal(remainingHoldMs("2026-11-30T12:04:59.000Z", now), 299_000);
assert.equal(remainingHoldMs("2026-11-30T11:59:00.000Z", now), 0);
assert.equal(remainingHoldMs("not-a-date", now), 0);

const heldUi = holdUiFromEnsureResult({
  result: "held",
  checkoutId: "c1",
  attemptId: "a1",
  expiresAt: "2026-11-30T12:05:00.000Z",
  lines: [{ productId: "p1", quantity: 1 }],
});
assert.equal(heldUi.phase, "active");
assert.equal(heldUi.expiresAt, "2026-11-30T12:05:00.000Z");

const bankUi = holdUiFromEnsureResult({
  result: "bank_active",
  checkoutId: "c1",
  attemptId: "a1",
  expiresAt: "2026-11-30T11:00:00.000Z",
});
assert.equal(bankUi.phase, "bank_active");
assert.equal(bankUi.expiresAt, null);

const paidUi = holdUiFromEnsureResult({
  result: "already_paid",
  checkoutId: "c1",
});
assert.equal(paidUi.phase, "bank_active");
assert.equal(paidUi.expiresAt, null);

assert.equal(shouldRestartHoldAfterRelease("released"), true);
assert.equal(shouldRestartHoldAfterRelease("absent"), true);
assert.equal(shouldRestartHoldAfterRelease("bank_active"), false);
assert.equal(shouldRestartHoldAfterRelease("completed"), false);
assert.equal(shouldRestartHoldAfterRelease("forbidden"), false);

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

const KEY_OLD = "550e8400-e29b-41d4-a716-446655440000";
const KEY_NEW = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const itemsKey = quoteSelectionKey([{ productId: "product-1", quantity: 1 }]);
const storage = memoryStorage();

const firstKey = resolveCheckoutHoldKey(storage, itemsKey, () => KEY_OLD);
assert.equal(firstKey, KEY_OLD);

// Expire → Return to Cart: confirmed release clears client state automatically.
assert.equal(shouldRestartHoldAfterRelease("released"), true);
clearReleasedCheckoutClientState(storage, firstKey);

// New Checkout → new selection-stable key → new 5-minute reservation identity.
const restartedKey = resolveCheckoutHoldKey(storage, itemsKey, () => KEY_NEW);
assert.equal(restartedKey, KEY_NEW);
assert.notEqual(restartedKey, firstKey);

// F5 / repeat ensure for the same open hold must keep the same key.
assert.equal(
  resolveCheckoutHoldKey(storage, itemsKey, () => KEY_OLD),
  KEY_NEW,
);

assert.equal(shouldRestartHoldAfterRelease("bank_active"), false);

const ttlSql = readFileSync(
  new URL("../../../docs/sql/add-checkout-hold-ttl.sql", import.meta.url),
  "utf8",
);
assert.match(ttlSql, /hold_expires_at/);
assert.match(ttlSql, /release_expired_checkout_holds/);
assert.match(
  readFileSync(new URL("../../actions/products/get-products.ts", import.meta.url), "utf8"),
  /releaseExpiredHoldsBeforeSellableRead/,
);
assert.match(
  readFileSync(new URL("../../actions/products/get-single-product.ts", import.meta.url), "utf8"),
  /releaseExpiredHoldsBeforeSellableRead/,
);
assert.match(ttlSql, /ensure_checkout_selection_hold/);
assert.match(ttlSql, /interval '5 minutes'/);
assert.match(ttlSql, /Never extend/);
assert.match(ttlSql, /Never blind-release a bank-touched attempt/);
assert.match(ttlSql, /checkout:hold_expired/);

const lifecycleSql = readFileSync(
  new URL("../../../docs/sql/add-checkout-lifecycle.sql", import.meta.url),
  "utf8",
);
assert.match(lifecycleSql, /hold_expires_at/);
assert.match(lifecycleSql, /Reuse an open selection hold when line items match/);
assert.match(lifecycleSql, /quarantine_late_completed/);

const cron = readFileSync(
  new URL("../../app/api/cron/bog-payments/route.ts", import.meta.url),
  "utf8",
);
assert.match(cron, /releaseExpiredCheckoutHolds/);

const timer = readFileSync(
  new URL("../../components/checkout/CheckoutHoldTimer.tsx", import.meta.url),
  "utf8",
);
assert.match(timer, /checkoutHoldTimerLabel/);
assert.match(timer, /checkoutHoldBackToCart/);
assert.match(timer, /checkoutHoldBankActiveTitle/);
assert.match(timer, /expired_released/);
assert.match(timer, /remainingMs <= 60_000/);
assert.doesNotMatch(timer, /expired=\{/);

const page = readFileSync(
  new URL("../../components/checkout/CheckoutPageContent.tsx", import.meta.url),
  "utf8",
);
assert.match(page, /expired_released/);
assert.match(page, /shouldRestartHoldAfterRelease/);
assert.match(page, /holdUiFromEnsureResult/);
assert.match(page, /returnToCartAfterHoldExpiry/);
assert.match(page, /writeCartCheckoutNotice/);
assert.match(page, /holdExpiryLockRef/);
assert.match(page, /leaveReleaseInFlightRef/);
assert.match(page, /Reminting here orphans/);
assert.match(page, /event\.preventDefault\(\)/);
assert.match(page, /popstate/);
assert.match(page, /releasePreparedHoldForLeave/);
assert.match(page, /holdExpiryLockRef\.current = true/);
assert.match(page, /history\.pushState\(null, \"\", \"\/checkout\"\)/);
assert.match(page, /window\.location\.assign\(safeDestination\)/);
assert.match(page, /window\.location\.assign\("\/cart"\)/);
assert.match(page, /A\. HTTP 400/);
assert.match(page, /orderErrorPaymentStartReleased/);
assert.match(page, /payment_redirect_unavailable/);
assert.doesNotMatch(page, /setHoldExpired\(true\)/);

const releaseAction = readFileSync(
  new URL("../../actions/orders/checkout-selection-hold.ts", import.meta.url),
  "utf8",
);
assert.match(releaseAction, /result: \"forbidden\"/);
assert.match(releaseAction, /revalidatePath/);
assert.match(releaseAction, /Do not pretend absent/);
