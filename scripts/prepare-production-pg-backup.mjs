/**
 * Prints Production PostgreSQL full logical backup commands.
 * Does NOT run backup. Does NOT print secrets.
 *
 * Requires operator-supplied Production DB password via env at run time:
 *   $env:SUPABASE_DB_PASSWORD = "<production-db-password>"
 *
 * Free plan: no PITR. These dumps are the restore source of truth.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCTION_REF = "kkdbbhddjfcacvtlitmw";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.join(root, "backups", `blades-prod-${stamp}`);

function readEnv(file) {
  const values = new Map();
  if (!existsSync(file)) return values;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const i = trimmed.indexOf("=");
    values.set(trimmed.slice(0, i).trim(), trimmed.slice(i + 1).trim().replace(/^["']|["']$/g, ""));
  }
  return values;
}

const hold = readEnv(path.join(root, ".env.local.hold"));
const url = hold.get("NEXT_PUBLIC_SUPABASE_URL") ?? "";
let host = "";
try {
  host = new URL(url).host;
} catch {
  host = "";
}

if (host && host !== `${PRODUCTION_REF}.supabase.co`) {
  console.error("refused: .env.local.hold does not point at Production blades");
  process.exit(1);
}

console.log(`# Production logical backup plan (NOT executed by this script)`);
console.log(`# Target ref: ${PRODUCTION_REF}`);
console.log(`# Output dir: ${outDir}`);
console.log(`# Free plan: no PITR — verify dump integrity before SQL/deploy.`);
console.log("");
console.log(`# Set before running dumps (not stored in repo):`);
console.log(`#   $env:SUPABASE_DB_PASSWORD = "<production-db-password>"`);
console.log(`#   $env:SUPABASE_DB_HOST = "<production-pooler-host>"  # from Supabase Dashboard → Database`);
console.log("");
console.log(`New-Item -ItemType Directory -Force -Path "${outDir}" | Out-Null`);
console.log(`$env:PGPASSWORD = $env:SUPABASE_DB_PASSWORD`);
console.log(`if (-not $env:SUPABASE_DB_HOST) { throw "missing_SUPABASE_DB_HOST" }`);
console.log(`if ($env:SUPABASE_DB_HOST -notmatch "pooler.supabase.com") { throw "refused_host" }`);
console.log(`$hostAddr = (Resolve-DnsName $env:SUPABASE_DB_HOST | Where-Object { $_.Type -eq 'A' } | Select-Object -First 1).IPAddress`);
console.log("");
console.log(`# 1) Roles`);
console.log(`pg_dumpall --roles-only -h $hostAddr -p 6543 -U postgres.${PRODUCTION_REF} -d postgres -f "${path.join(outDir, "roles.sql")}"`);
console.log("");
console.log(`# 2) Schema`);
console.log(`pg_dump -h $hostAddr -p 6543 -U postgres.${PRODUCTION_REF} -d postgres --schema-only --no-owner --no-privileges -f "${path.join(outDir, "schema.sql")}"`);
console.log("");
console.log(`# 3) Data`);
console.log(`pg_dump -h $hostAddr -p 6543 -U postgres.${PRODUCTION_REF} -d postgres --data-only --no-owner --no-privileges --disable-triggers -f "${path.join(outDir, "data.sql")}"`);
console.log("");
console.log(`# Integrity checks (after dump)`);
console.log(`Get-Item "${path.join(outDir, "roles.sql")}", "${path.join(outDir, "schema.sql")}", "${path.join(outDir, "data.sql")}" | Select-Object Name, Length`);
console.log(`Select-String -Path "${path.join(outDir, "data.sql")}" -Pattern "COPY public.orders" | Select-Object -First 1`);
console.log(`Select-String -Path "${path.join(outDir, "data.sql")}" -Pattern "10024" | Select-Object -First 3`);
console.log("");
console.log(`# Restore drill (empty scratch DB only — never Production):`);
console.log(`#   psql ... -f roles.sql`);
console.log(`#   psql ... -f schema.sql`);
console.log(`#   psql ... -f data.sql`);
console.log(`#   SELECT id, order_number FROM public.orders WHERE order_number = 10024;`);
