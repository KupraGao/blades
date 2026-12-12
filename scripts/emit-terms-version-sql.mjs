import { writeFileSync } from "node:fs";

import { CURRENT_TERMS_VERSION, termsSnapshotBody } from "../src/lib/orders/terms-version.ts";

const ka = termsSnapshotBody("ka");
const en = termsSnapshotBody("en");
const kaTag = "$blades_terms_ka$";
const enTag = "$blades_terms_en$";

if (ka.includes(kaTag) || en.includes(enTag) || ka.includes(enTag) || en.includes(kaTag)) {
  throw new Error("terms text contains the SQL dollar tag");
}

const sql = `-- New published terms for checkouts started after this version.
-- Inserts one row. Does not update or delete version 2026-11-27.
-- Does not update orders, checkouts, stock, or payment records.
-- Run this statement before deploying the application that sends ${CURRENT_TERMS_VERSION}.
-- A checkout already stored with 2026-11-27 keeps that version when its order is created.

INSERT INTO public.terms_versions (version, body_ka, body_en)
SELECT
  '${CURRENT_TERMS_VERSION}',
  ${kaTag}${ka}${kaTag},
  ${enTag}${en}${enTag}
WHERE NOT EXISTS (
  SELECT 1 FROM public.terms_versions WHERE version = '${CURRENT_TERMS_VERSION}'
);
`;

writeFileSync(new URL("../docs/sql/add-terms-version-2026-12-12.sql", import.meta.url), sql);
