-- Registration consent for a new Auth user.
-- Does not change profiles, orders, checkouts, stock, payment records,
-- or the text of any published terms version.
--
-- The register action sends the current terms version in user metadata
-- only after the checkbox is checked. This trigger stores that version
-- and the database clock. It does not trust a client timestamp.
--
-- Direct Auth signup is not blocked by an HMAC, a Vault secret, or
-- another signing key. A direct request that omits terms_version still
-- creates the user and writes no consent row. A direct request that
-- supplies a published version records that version without the checkbox.
-- An unknown version is rejected so it cannot be stored.
--
-- Deleting the Auth user sets user_id to null and keeps the row.
-- That delete is not blocked. terms_version and accepted_at stay as stored.

BEGIN;

CREATE TABLE IF NOT EXISTS public.registration_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  terms_version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'registration_consents_user_id_fkey'
      AND conrelid = 'public.registration_consents'::regclass
  ) THEN
    ALTER TABLE public.registration_consents
      ADD CONSTRAINT registration_consents_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'registration_consents_terms_version_fkey'
      AND conrelid = 'public.registration_consents'::regclass
  ) THEN
    ALTER TABLE public.registration_consents
      ADD CONSTRAINT registration_consents_terms_version_fkey
      FOREIGN KEY (terms_version) REFERENCES public.terms_versions (version);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS registration_consents_user_id_uidx
  ON public.registration_consents (user_id)
  WHERE user_id IS NOT NULL;

ALTER TABLE public.registration_consents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.registration_consents FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_registration_consent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_version text;
BEGIN
  v_version := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'terms_version', '')), '');

  IF v_version IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.terms_versions
    WHERE terms_versions.version = v_version
  ) THEN
    RAISE EXCEPTION 'registration:terms_version_invalid' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.registration_consents (user_id, terms_version)
  VALUES (NEW.id, v_version);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_registration_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS registration_consents_after_user_insert ON auth.users;
CREATE TRIGGER registration_consents_after_user_insert
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.record_registration_consent();

CREATE OR REPLACE FUNCTION public.protect_registration_consent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'registration_consent_immutable' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.terms_version IS DISTINCT FROM OLD.terms_version
     OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
     OR (NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    RAISE EXCEPTION 'registration_consent_immutable' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_registration_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS registration_consents_protect ON public.registration_consents;
CREATE TRIGGER registration_consents_protect
  BEFORE UPDATE OR DELETE ON public.registration_consents
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_registration_consent();

COMMIT;
