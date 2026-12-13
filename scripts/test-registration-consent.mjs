// Isolated loopback PostgreSQL. Does not use a hosted Supabase project.
// Usage: node scripts/test-registration-consent.mjs <postgres bin directory>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename, resolve } from "node:path";
import net from "node:net";

const binDir = process.argv[2];
if (!binDir) {
  throw new Error("Pass the local PostgreSQL bin directory.");
}

const root = mkdtempSync(join(tmpdir(), "blades-registration-consent-"));
const dataDir = join(root, "pg");
const password = randomUUID();
const passfile = join(root, "password");
writeFileSync(passfile, password, { mode: 0o600 });
const portProbe = net.createServer();
await new Promise((resolveListen) => portProbe.listen(0, "127.0.0.1", resolveListen));
const port = portProbe.address().port;
await new Promise((resolveClose) => portProbe.close(resolveClose));

const env = {
  ...process.env,
  PGPASSWORD: password,
  PGCLIENTENCODING: "UTF8",
  PATH: `${binDir};${process.env.PATH ?? ""}`,
};

function pg(command, args) {
  execFileSync(join(binDir, command), args, {
    env,
    windowsHide: true,
    stdio: "inherit",
    timeout: 90000,
  });
}

function psql(args, allowFailure = false) {
  try {
    return execFileSync(join(binDir, "psql.exe"), [
      "-h", "127.0.0.1",
      "-p", String(port),
      "-U", "postgres",
      "-d", "postgres",
      "-X",
      "-q",
      "-v", "ON_ERROR_STOP=1",
      ...args,
    ], {
      env,
      encoding: "utf8",
      windowsHide: true,
      timeout: 90000,
    }).trim();
  } catch (error) {
    if (allowFailure) {
      return `${error.stdout ?? ""}\n${error.stderr ?? ""}`;
    }
    throw error;
  }
}

function query(sql) {
  return psql(["-t", "-A", "-c", sql]);
}

let started = false;
try {
  pg("initdb.exe", [
    "-D", dataDir,
    "-U", "postgres",
    "-A", "scram-sha-256",
    "--pwfile", passfile,
    "--locale=C",
    "--encoding=UTF8",
    "--no-sync",
  ]);
  pg("pg_ctl.exe", [
    "-D", dataDir,
    "-l", join(root, "postgres.log"),
    "-o", `-h 127.0.0.1 -p ${port}`,
    "-w", "start",
  ]);
  started = true;

  writeFileSync(join(root, "fixture.sql"), `
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE TABLE public.terms_versions (
      version text PRIMARY KEY,
      body_ka text NOT NULL,
      body_en text NOT NULL,
      published_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
    END $$;
  `);

  psql(["-f", join(root, "fixture.sql")]);
  psql(["-f", join(process.cwd(), "docs/sql/add-terms-version-2026-12-13.sql")]);
  psql(["-f", join(process.cwd(), "docs/sql/add-registration-consent.sql")]);

  const coverageFile = join(root, "coverage.sql");
  writeFileSync(coverageFile, `
    SELECT (body_ka LIKE '%ეს წესები და პირობები%'
      AND body_ka LIKE '%უსაფრთხოების პოლიტიკა%'
      AND body_ka LIKE '%შეძენა ნიშნავს%'
      AND body_en LIKE '%These terms and conditions%'
      AND body_en LIKE '%Security Policy%'
      AND body_en LIKE '%A purchase means%')::text
    FROM public.terms_versions
    WHERE version = '2026-12-13';
  `, "utf8");
  const covered = psql(["-t", "-A", "-f", coverageFile]);
  assert.equal(covered, "true");

  const userId = query(`
    INSERT INTO auth.users (email, raw_user_meta_data)
    VALUES ('consent@example.test', jsonb_build_object('terms_version', '2026-12-13', 'accepted_at', '2000-01-01'))
    RETURNING id
  `);
  const stored = query(`
    SELECT user_id::text || '|' || terms_version || '|' ||
      (accepted_at > timestamptz '2001-01-01')::text || '|' ||
      (accepted_at <= clock_timestamp())::text
    FROM public.registration_consents
    WHERE user_id = '${userId}'
  `);
  assert.equal(stored, `${userId}|2026-12-13|true|true`);

  query("DELETE FROM auth.users WHERE email = 'consent@example.test'");
  const kept = query(`
    SELECT (user_id IS NULL)::text || '|' || terms_version || '|' || (accepted_at IS NOT NULL)::text
    FROM public.registration_consents
  `);
  assert.equal(kept, "true|2026-12-13|true");
  assert.equal(query("SELECT count(*) FROM auth.users WHERE email = 'consent@example.test'"), "0");

  query("INSERT INTO auth.users (email) VALUES ('plain@example.test')");
  assert.equal(query("SELECT count(*)::text FROM public.registration_consents"), "1");

  const rejected = psql([
    "-c",
    "INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('bad@example.test', '{\"terms_version\":\"not-a-version\"}'::jsonb)",
  ], true);
  assert.match(rejected, /registration:terms_version_invalid/);
  assert.equal(query("SELECT count(*) FROM auth.users WHERE email = 'bad@example.test'"), "0");

  const mutated = psql([
    "-c",
    "UPDATE public.registration_consents SET accepted_at = clock_timestamp()",
  ], true);
  assert.match(mutated, /registration_consent_immutable/);

  const removed = psql(["-c", "DELETE FROM public.registration_consents"], true);
  assert.match(removed, /registration_consent_immutable/);
  assert.equal(query("SELECT count(*)::text FROM public.registration_consents"), "1");

  assert.equal(
    query("SELECT has_table_privilege('anon', 'public.registration_consents', 'SELECT')::text"),
    "false",
  );
  assert.equal(
    query("SELECT has_table_privilege('authenticated', 'public.registration_consents', 'INSERT')::text"),
    "false",
  );

  console.log("registration consent local postgres: ok");
} finally {
  if (started) {
    try {
      pg("pg_ctl.exe", ["-D", dataDir, "-m", "fast", "-w", "stop"]);
    } catch (error) {
      const logPath = join(root, "postgres.log");
      try {
        console.error(readFileSync(logPath, "utf8"));
      } catch {
        // The log is only a diagnostic for a failed stop.
      }
      throw error;
    }
  }
  if (dirname(root) === resolve(tmpdir()) && basename(root).startsWith("blades-registration-consent-")) {
    rmSync(root, { recursive: true, force: true });
  }
}
