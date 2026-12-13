import { en } from "@/dictionaries/en";
import { ka } from "@/dictionaries/ka";

// Version stored on a new checkout. The published terms, the Security
// Policy, and the purchase, delivery and return rules are one agreement:
// the terms name the other two texts as integral annexes.
// The row is inserted by docs/sql/add-terms-version-2026-12-13.sql.
// Versions 2026-11-27 and 2026-12-12 stay immutable for orders that already reference them.
// An order with a null version is not backfilled.
export const CURRENT_TERMS_VERSION = "2026-12-13";

export const CURRENT_TERMS_SNAPSHOT = {
  version: CURRENT_TERMS_VERSION,
  ka: {
    general: ka.legalTermsGeneralBody,
    definitions: ka.legalTermsDefinitionsBody,
    art1: ka.legalTermsArt1Body,
    art2: ka.legalTermsArt2Body,
    art3: ka.legalTermsArt3Body,
    art4: ka.legalTermsArt4Body,
    art5: ka.legalTermsArt5Body,
    art6: ka.legalTermsArt6Body,
    art7: ka.legalTermsArt7Body,
    art8: ka.legalTermsArt8Body,
    art9: ka.legalTermsArt9Body,
    privacyIntro: ka.legalPrivacyIntro,
    privacyWhat: ka.legalPrivacyWhatBody,
    privacyKinds: ka.legalPrivacyKindsBody,
    privacyPurpose: ka.legalPrivacyPurposeBody,
    privacyRights: ka.legalPrivacyRightsBody,
    privacyBasis: ka.legalPrivacyBasisBody,
    privacyConsent: ka.legalPrivacyConsentBody,
    privacyCookies: ka.legalPrivacyCookiesBody,
    privacySources: ka.legalPrivacySourcesBody,
    privacyContact: ka.legalPrivacyContactBody,
    purchaseIntro: ka.legalPurchaseIntro,
    purchaseBuy: ka.legalPurchaseBuyBody,
    purchaseDelivery: ka.legalPurchaseDeliveryBody,
    purchaseReturn: ka.legalPurchaseReturnBody,
    purchaseDefect: ka.legalPurchaseDefectBody,
  },
  en: {
    general: en.legalTermsGeneralBody,
    definitions: en.legalTermsDefinitionsBody,
    art1: en.legalTermsArt1Body,
    art2: en.legalTermsArt2Body,
    art3: en.legalTermsArt3Body,
    art4: en.legalTermsArt4Body,
    art5: en.legalTermsArt5Body,
    art6: en.legalTermsArt6Body,
    art7: en.legalTermsArt7Body,
    art8: en.legalTermsArt8Body,
    art9: en.legalTermsArt9Body,
    privacyIntro: en.legalPrivacyIntro,
    privacyWhat: en.legalPrivacyWhatBody,
    privacyKinds: en.legalPrivacyKindsBody,
    privacyPurpose: en.legalPrivacyPurposeBody,
    privacyRights: en.legalPrivacyRightsBody,
    privacyBasis: en.legalPrivacyBasisBody,
    privacyConsent: en.legalPrivacyConsentBody,
    privacyCookies: en.legalPrivacyCookiesBody,
    privacySources: en.legalPrivacySourcesBody,
    privacyContact: en.legalPrivacyContactBody,
    purchaseIntro: en.legalPurchaseIntro,
    purchaseBuy: en.legalPurchaseBuyBody,
    purchaseDelivery: en.legalPurchaseDeliveryBody,
    purchaseReturn: en.legalPurchaseReturnBody,
    purchaseDefect: en.legalPurchaseDefectBody,
  },
} as const;

export function termsSnapshotBody(language: "ka" | "en"): string {
  return Object.values(CURRENT_TERMS_SNAPSHOT[language]).join("\n\n");
}
