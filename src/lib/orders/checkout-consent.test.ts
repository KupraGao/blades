import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { registrationConsentData } from "../auth/registration-consent";
import { CURRENT_TERMS_VERSION } from "./terms-version";

const actionSource = readFileSync(
  new URL("../../actions/orders/create-order.ts", import.meta.url),
  "utf8",
);
const pageSource = readFileSync(
  new URL("../../components/checkout/CheckoutPageContent.tsx", import.meta.url),
  "utf8",
);
const summarySource = readFileSync(
  new URL("../../components/checkout/summary/OrderSummary.tsx", import.meta.url),
  "utf8",
);
const recordSource = readFileSync(
  new URL("./create-checkout-order-record.ts", import.meta.url),
  "utf8",
);
const lifecycleSql = readFileSync(
  new URL("../../../docs/sql/add-checkout-lifecycle.sql", import.meta.url),
  "utf8",
);

test("checkout consent uses the current terms version and the existing checkout clock", () => {
  assert.deepEqual(registrationConsentData(false), { ok: false });
  assert.equal(registrationConsentData(true).ok, true);
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-22-v2");

  const consentCheck = actionSource.indexOf("registrationConsentData(acceptedTerms)");
  const checkoutStart = actionSource.indexOf("beginOnlineCheckout(supabase, input)");
  assert.ok(consentCheck > 0 && consentCheck < checkoutStart);
  assert.match(actionSource, /orderErrorCheckoutConsentRequired/);
  assert.match(actionSource, /mode === "create" && order\.paymentMethod === "online"/);

  assert.match(pageSource, /useState\(false\)/);
  assert.match(pageSource, /acceptedTerms !== true/);
  assert.match(pageSource, /acceptedTerms,/);
  assert.match(summarySource, /accountConsentTermsLink/);
  assert.match(summarySource, /accountConsentPrivacyLink/);
  assert.match(summarySource, /href="\/terms"/);
  assert.match(summarySource, /href="\/privacy"/);

  assert.match(recordSource, /terms_version: CURRENT_TERMS_VERSION/);
  assert.match(lifecycleSql, /terms_accepted_at = clock_timestamp\(\)/);
  assert.doesNotMatch(actionSource, /CREATE TABLE|ADD COLUMN/i);
});
