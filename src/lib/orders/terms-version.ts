import { en } from "@/dictionaries/en";
import { ka } from "@/dictionaries/ka";
import { getStoreAddress, STORE_CONTACT, type StorefrontLanguage } from "@/lib/storefront/contact";
import { withdrawalNotice } from "@/lib/storefront/withdrawal-notice";

// Insert docs/sql/add-terms-version-<version>.sql before deploying.
// Existing orders and registrations retain their original agreement.
export const CURRENT_TERMS_VERSION = "2026-12-22";

function snapshot(language: StorefrontLanguage) {
  const t = language === "ka" ? ka : en;
  const address = getStoreAddress(language);
  const hours = t.storeHours.replace("{hours}", STORE_CONTACT.hours);
  const contact = [
    address,
    hours,
    ...STORE_CONTACT.phones.map((phone) => phone.display),
    STORE_CONTACT.publicEmail,
  ].join("\n");
  const trader = [
    STORE_CONTACT.traderName[language],
    `${t.traderIdLabel} ${STORE_CONTACT.traderId}`,
    contact,
  ].join("\n");

  const section = (...parts: string[]) => parts.join("\n\n");
  return {
    general: section(t.termsTitle, t.legalTermsGeneralTitle, trader, t.legalTermsGeneralBody),
    definitions: section(t.legalTermsDefinitionsTitle, t.legalTermsDefinitionsBody),
    art1: section(t.legalTermsArt1Title, t.legalTermsArt1Body),
    art2: section(t.legalTermsArt2Title, t.legalTermsArt2Body),
    art3: section(t.legalTermsArt3Title, t.legalTermsArt3Body),
    art4: section(t.legalTermsArt4Title, t.legalTermsArt4Body),
    art5: section(t.legalTermsArt5Title, t.legalTermsArt5Body),
    art6: section(t.legalTermsArt6Title, t.legalTermsArt6Body),
    art7: section(t.legalTermsArt7Title, t.legalTermsArt7Body),
    art8: section(t.legalTermsArt8Title, t.legalTermsArt8Body, trader),
    art9: section(t.legalTermsArt9Title, t.legalTermsArt9Body),
    privacyIntro: section(t.legalAnnexPrivacy, t.legalPrivacyIntro),
    privacyWhat: section(t.legalPrivacyWhatTitle, t.legalPrivacyWhatBody, trader),
    privacyKinds: section(t.legalPrivacyKindsTitle, t.legalPrivacyKindsBody),
    privacyPurpose: section(t.legalPrivacyPurposeTitle, t.legalPrivacyPurposeBody),
    privacySources: section(t.legalPrivacySourcesTitle, t.legalPrivacySourcesBody),
    privacyBasis: section(t.legalPrivacyBasisTitle, t.legalPrivacyBasisBody),
    privacyConsent: section(t.legalPrivacyConsentTitle, t.legalPrivacyConsentBody),
    privacyCookies: section(t.legalPrivacyCookiesTitle, t.legalPrivacyCookiesBody),
    privacyRights: section(t.legalPrivacyRightsTitle, t.legalPrivacyRightsBody),
    privacyContact: section(t.privacyContactTitle, t.legalPrivacyContactBody, address, STORE_CONTACT.publicEmail),
    purchaseIntro: section(t.legalAnnexPurchase, t.legalPurchaseIntro),
    purchaseBuy: section(t.legalPurchaseBuyTitle, t.legalPurchaseBuyBody),
    purchaseDelivery: section(t.legalPurchaseDeliveryTitle, t.legalPurchaseDeliveryBody, address, hours),
    purchaseReturn: section(t.legalPurchaseReturnTitle, t.legalPurchaseReturnBody),
    purchaseRefund: section(t.legalPurchaseRefundTitle, t.legalPurchaseRefundBody),
    purchaseStore: section(t.legalPurchaseStoreTitle, t.legalPurchaseStoreBody),
    purchaseDefect: section(t.legalPurchaseDefectTitle, t.legalPurchaseDefectBody, STORE_CONTACT.publicEmail),
    withdrawal: section(t.withdrawalTitle, t.withdrawalIntro, withdrawalNotice(language)),
    purchaseContact: section(t.legalPurchaseContactTitle, contact),
  } as const;
}

export const CURRENT_TERMS_SNAPSHOT = {
  version: CURRENT_TERMS_VERSION,
  ka: snapshot("ka"),
  en: snapshot("en"),
} as const;

export function termsSnapshotBody(language: StorefrontLanguage): string {
  return Object.values(CURRENT_TERMS_SNAPSHOT[language]).join("\n\n");
}
