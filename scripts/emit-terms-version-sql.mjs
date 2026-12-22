import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { CURRENT_TERMS_VERSION, termsSnapshotBody } from "../src/lib/orders/terms-version.ts";

const ka = termsSnapshotBody("ka");
const en = termsSnapshotBody("en");
const kaTag = "$blades_terms_ka$";
const enTag = "$blades_terms_en$";

if (ka.includes(kaTag) || en.includes(enTag) || ka.includes(enTag) || en.includes(kaTag)) {
  throw new Error("terms text contains the SQL dollar tag");
}

const sql = `-- Terms and annexes for new registrations and checkouts.
-- Inserts one row. Earlier versions and existing agreements remain unchanged.
-- Run this statement before deploying the application that sends ${CURRENT_TERMS_VERSION}.

INSERT INTO public.terms_versions (version, body_ka, body_en)
SELECT
  '${CURRENT_TERMS_VERSION}',
  ${kaTag}${ka}${kaTag},
  ${enTag}${en}${enTag}
WHERE NOT EXISTS (
  SELECT 1 FROM public.terms_versions WHERE version = '${CURRENT_TERMS_VERSION}'
);
`;

const file = new URL(`../docs/sql/add-terms-version-${CURRENT_TERMS_VERSION}.sql`, import.meta.url);
if (!existsSync(file)) {
  writeFileSync(file, sql, { flag: "wx" });
} else if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== sql) {
  throw new Error("This terms version already exists with different text. Choose a new version.");
}
