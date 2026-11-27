import { en } from "@/dictionaries/en";
import { ka } from "@/dictionaries/ka";

// The version stored on a new order. The text lives in the dictionaries and
// is copied into terms_versions by the checkout migration. Old orders keep
// a null version; nothing here backfills them.
export const CURRENT_TERMS_VERSION = "2026-11-27";

export const CURRENT_TERMS_SNAPSHOT = {
  version: CURRENT_TERMS_VERSION,
  ka: {
    scope: ka.termsScopeBody,
    products: ka.termsProductsBody,
    ordering: ka.termsOrderingBody,
    payment: ka.termsPaymentBody,
    withdrawal: ka.termsWithdrawalBody,
  },
  en: {
    scope: en.termsScopeBody,
    products: en.termsProductsBody,
    ordering: en.termsOrderingBody,
    payment: en.termsPaymentBody,
    withdrawal: en.termsWithdrawalBody,
  },
} as const;
