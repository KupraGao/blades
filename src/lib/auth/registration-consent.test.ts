import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { registrationConsentData } from "./registration-consent";
import { CURRENT_TERMS_VERSION, termsSnapshotBody } from "../orders/terms-version";

const actionSource = readFileSync(
  new URL("../../actions/auth/customer-register.ts", import.meta.url),
  "utf8",
);
const formSource = readFileSync(
  new URL("../../components/account/CustomerRegisterForm.tsx", import.meta.url),
  "utf8",
);
const termsSql = readFileSync(
  new URL(`../../../docs/sql/add-terms-version-${CURRENT_TERMS_VERSION}.sql`, import.meta.url),
  "utf8",
);
const consentSql = readFileSync(
  new URL("../../../docs/sql/add-registration-consent.sql", import.meta.url),
  "utf8",
);

function sqlBody(source: string, tag: string): string {
  const marker = `$${tag}$`;
  const start = source.indexOf(marker);
  const end = source.indexOf(marker, start + marker.length);
  assert.ok(start >= 0 && end > start);
  return source.slice(start + marker.length, end);
}

test("registration without the checkbox does not choose a terms version", () => {
  assert.deepEqual(registrationConsentData(false), { ok: false });
  assert.deepEqual(registrationConsentData(true), {
    ok: true,
    termsVersion: CURRENT_TERMS_VERSION,
  });
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-22-v2");

  const consentCheck = actionSource.indexOf("registrationConsentData(input.acceptedTerms)");
  const clientCall = actionSource.indexOf("await createClient()");
  assert.ok(consentCheck > 0 && consentCheck < clientCall);
  assert.match(actionSource, /terms_version: consent\.termsVersion/);
  assert.match(actionSource, /accountAuthConsentRequired/);
  assert.match(formSource, /useState\(false\)/);
  assert.match(formSource, /if \(!acceptedTerms\)/);
  assert.match(formSource, /acceptedTerms,/);
});

test("the stored version includes both annexes and email instructions without a form or personal ID", () => {
  const ka = sqlBody(termsSql, "blades_terms_ka");
  const en = sqlBody(termsSql, "blades_terms_en");

  assert.equal(ka, termsSnapshotBody("ka"));
  assert.equal(en, termsSnapshotBody("en"));
  assert.match(ka, /ეს წესები და პირობები/);
  assert.match(ka, /უსაფრთხოების პოლიტიკა/);
  assert.match(ka, /შეძენა ნიშნავს/);
  assert.match(en, /These terms and conditions/);
  assert.match(en, /Security Policy/);
  assert.match(en, /A purchase means/);
  assert.match(ka, /მოგვწერეთ ელფოსტით/);
  assert.match(en, /email us before the deadline/i);
  assert.doesNotMatch(ka, /უარის თქმის ფორმა|საიდენტიფიკაციო კოდი|_{5,}|\b\d{11}\b/);
  assert.doesNotMatch(en, /withdrawal form|identification number\s*\d|_{5,}|\b\d{11}\b/i);
  assert.match(ka, /მაღაზიაში შეძენილი უნაკლო ნივთი/);
  assert.match(en, /2 calendar days of purchase/);
});

test("registration consent storage keeps history without a signing secret", () => {
  assert.match(consentSql, /ON DELETE SET NULL/);
  assert.match(consentSql, /clock_timestamp\(\)/);
  assert.match(consentSql, /REFERENCES public\.terms_versions \(version\)/);
  const executableSql = consentSql.replace(/--.*$/gm, "");
  assert.doesNotMatch(executableSql, /hmac|vault|ORDER_ACCESS_SECRET/i);
});
