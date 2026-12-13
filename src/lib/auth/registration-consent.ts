import { CURRENT_TERMS_VERSION } from "@/lib/orders/terms-version";

// The browser does not choose the version or the time.
// Auth user metadata only carries the server's current version.
// The database trigger records clock_timestamp() when that version exists.
export function registrationConsentData(acceptedTerms: boolean):
  | { ok: true; termsVersion: typeof CURRENT_TERMS_VERSION }
  | { ok: false } {
  if (acceptedTerms !== true) {
    return { ok: false };
  }

  return {
    ok: true,
    termsVersion: CURRENT_TERMS_VERSION,
  };
}
