"use client";

import Link from "next/link";

import {
  InfoPageShell,
  InfoSection,
  infoLinkClassName,
} from "@/components/info/InfoPageShell";
import { useLanguage } from "@/context/LanguageContext";
import {
  STORE_CONTACT,
  getStoreAddress,
  getStoreAddressLines,
  getStoreMapsDirectionsUrl,
} from "@/lib/storefront/contact";

function PublicEmailLink() {
  return (
    <a href={`mailto:${STORE_CONTACT.publicEmail}`} className={infoLinkClassName}>
      {STORE_CONTACT.publicEmail}
    </a>
  );
}

function StoreAddress() {
  const { language } = useLanguage();

  return (
    <a
      href={getStoreMapsDirectionsUrl()}
      target="_blank"
      rel="noopener noreferrer"
      className={infoLinkClassName}
    >
      {getStoreAddress(language)}
    </a>
  );
}

function StoreContactDetails() {
  const { t } = useLanguage();

  return (
    <address className="not-italic">
      <p><StoreAddress /></p>
      <p>{t.storeHours.replace("{hours}", STORE_CONTACT.hours)}</p>
      {STORE_CONTACT.phones.map((phone) => (
        <p key={phone.tel}>
          <a href={`tel:${phone.tel}`} className={infoLinkClassName}>
            {phone.display}
          </a>
        </p>
      ))}
      <p><PublicEmailLink /></p>
    </address>
  );
}

function TraderDetails() {
  const { language, t } = useLanguage();

  return (
    <div className="space-y-2">
      <p>{STORE_CONTACT.traderName[language]}</p>
      <p>{t.traderIdLabel} {STORE_CONTACT.traderId}</p>
      <StoreContactDetails />
    </div>
  );
}

function InfoParagraphs({ text }: { text: string }) {
  return text.split("\n\n").map((paragraph) => (
    <p key={paragraph} className="whitespace-pre-line">
      {paragraph}
    </p>
  ));
}

export function AboutPageContent() {
  const { t, language } = useLanguage();
  const addressLines = getStoreAddressLines(language);
  const mapsUrl = getStoreMapsDirectionsUrl();

  return (
    <InfoPageShell title={t.aboutTitle} intro={t.aboutIntro}>
      <InfoSection title={t.aboutCatalogTitle}>
        <p>{t.aboutCatalogBody}</p>
      </InfoSection>

      <InfoSection title={t.aboutStoreTitle}>
        <p>{t.aboutStoreBody}</p>
        <p>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={infoLinkClassName}
          >
            {addressLines.join(", ")}
          </a>
        </p>
        <p>
          <Link href="/contact" className={infoLinkClassName}>
            {t.contact}
          </Link>
        </p>
      </InfoSection>
    </InfoPageShell>
  );
}

export function DeliveryPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.deliveryTitle} intro={t.deliveryIntro}>
      <InfoSection title={t.deliveryPickupTitle}>
        <p>{t.deliveryPickupBody}</p>
        <StoreContactDetails />
        <p>{t.deliveryPickupContractBody}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/payment-methods" className={infoLinkClassName}>
            {t.navPaymentMethods}
          </Link>
          <Link href="/returns" className={infoLinkClassName}>
            {t.navReturns}
          </Link>
        </p>
      </InfoSection>
    </InfoPageShell>
  );
}

export function PaymentMethodsPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.paymentInfoTitle} intro={t.paymentInfoIntro}>
      <InfoSection title={t.paymentInfoPickupTitle}>
        <p>{t.paymentInfoPickupBody}</p>
      </InfoSection>

      <InfoSection title={t.paymentInfoOnlineTitle}>
        <p>{t.paymentInfoOnlineBody}</p>
        <Link href="/delivery" className={infoLinkClassName}>
          {t.navDelivery}
        </Link>
      </InfoSection>

      <InfoSection title={t.paymentInfoContactTitle}>
        <StoreContactDetails />
        <Link href="/returns" className={infoLinkClassName}>
          {t.navReturns}
        </Link>
      </InfoSection>
    </InfoPageShell>
  );
}

export function ReturnsPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.returnsTitle} intro={t.legalPurchaseIntro}>
      <InfoSection title={t.legalPurchaseBuyTitle}>
        <InfoParagraphs text={t.legalPurchaseBuyBody} />
      </InfoSection>

      <InfoSection title={t.legalPurchaseDeliveryTitle}>
        <InfoParagraphs text={t.legalPurchaseDeliveryBody} />
        <p>
          <Link href="/delivery" className={infoLinkClassName}>
            {t.navDelivery}
          </Link>
        </p>
      </InfoSection>

      <InfoSection title={t.legalPurchaseReturnTitle}>
        <InfoParagraphs text={t.legalPurchaseReturnBody} />
        <p>
          <Link href="/withdrawal" className={infoLinkClassName}>
            {t.navWithdrawal}
          </Link>
        </p>
        <p><PublicEmailLink /></p>
        <p><StoreAddress /></p>
      </InfoSection>

      <InfoSection title={t.legalPurchaseDefectTitle}>
        <InfoParagraphs text={t.legalPurchaseDefectBody} />
      </InfoSection>
    </InfoPageShell>
  );
}

export function PrivacyPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.privacyTitle} intro={t.legalPrivacyIntro}>
      <InfoSection title={t.legalPrivacyWhatTitle}>
        <InfoParagraphs text={t.legalPrivacyWhatBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyKindsTitle}>
        <InfoParagraphs text={t.legalPrivacyKindsBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyPurposeTitle}>
        <InfoParagraphs text={t.legalPrivacyPurposeBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyRightsTitle}>
        <InfoParagraphs text={t.legalPrivacyRightsBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyBasisTitle}>
        <InfoParagraphs text={t.legalPrivacyBasisBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyConsentTitle}>
        <InfoParagraphs text={t.legalPrivacyConsentBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyCookiesTitle}>
        <InfoParagraphs text={t.legalPrivacyCookiesBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacySourcesTitle}>
        <InfoParagraphs text={t.legalPrivacySourcesBody} />
      </InfoSection>

      <InfoSection title={t.privacyContactTitle}>
        <p>{t.legalPrivacyContactBody}</p>
        <p>
          <PublicEmailLink />
        </p>
        <p>
          <Link href="/terms" className={infoLinkClassName}>
            {t.navTerms}
          </Link>
        </p>
      </InfoSection>
    </InfoPageShell>
  );
}

export function TermsPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.termsTitle}>
      <InfoSection title={t.legalTermsGeneralTitle}>
        <TraderDetails />
        <InfoParagraphs text={t.legalTermsGeneralBody} />
      </InfoSection>

      <InfoSection title={t.legalTermsDefinitionsTitle}>
        <InfoParagraphs text={t.legalTermsDefinitionsBody} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt1Title}>
        <InfoParagraphs text={t.legalTermsArt1Body} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt2Title}>
        <InfoParagraphs text={t.legalTermsArt2Body} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt3Title}>
        <InfoParagraphs text={t.legalTermsArt3Body} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt4Title}>
        <InfoParagraphs text={t.legalTermsArt4Body} />
        <p>
          <Link href="/returns" className={infoLinkClassName}>
            {t.navReturns}
          </Link>
        </p>
      </InfoSection>

      <InfoSection title={t.legalTermsArt5Title}>
        <InfoParagraphs text={t.legalTermsArt5Body} />
        <p>
          <Link href="/privacy" className={infoLinkClassName}>
            {t.navPrivacy}
          </Link>
        </p>
      </InfoSection>

      <InfoSection title={t.legalTermsArt6Title}>
        <InfoParagraphs text={t.legalTermsArt6Body} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt7Title}>
        <InfoParagraphs text={t.legalTermsArt7Body} />
      </InfoSection>

      <InfoSection title={t.legalTermsArt8Title}>
        <InfoParagraphs text={t.legalTermsArt8Body} />
        <TraderDetails />
      </InfoSection>

      <InfoSection title={t.legalTermsArt9Title}>
        <InfoParagraphs text={t.legalTermsArt9Body} />
      </InfoSection>
    </InfoPageShell>
  );
}

export function FaqPageContent() {
  const { t } = useLanguage();

  const items = [
    {
      question: t.faqQContact,
      answer: <TraderDetails />,
      href: "/contact",
      linkLabel: t.contact,
    },
    {
      question: t.faqQOrder,
      answer: <p>{t.faqAOrder}</p>,
      href: "/terms",
      linkLabel: t.navTerms,
    },
    {
      question: t.faqQPayment,
      answer: <p>{t.faqAPayment}</p>,
      href: "/payment-methods",
      linkLabel: t.navPaymentMethods,
    },
    {
      question: t.faqQDelivery,
      answer: <p>{t.faqADelivery}</p>,
      href: "/delivery",
      linkLabel: t.navDelivery,
    },
    {
      question: t.faqQReturns,
      answer: <p>{t.faqAReturns}</p>,
      href: "/returns",
      linkLabel: t.navReturns,
    },
    {
      question: t.faqQDefect,
      answer: <p>{t.faqADefect}</p>,
      href: "/returns",
      linkLabel: t.navReturns,
    },
    {
      question: t.faqQComplaints,
      answer: (
        <>
          <div>
            <p>{t.complaintEmailLabel}</p>
            <PublicEmailLink />
          </div>
          <p>{t.faqAComplaints}</p>
        </>
      ),
      href: "/privacy",
      linkLabel: t.navPrivacy,
    },
  ];

  return (
    <InfoPageShell title={t.faqTitle}>
      <div className="space-y-3">
        {items.map(({ question, answer, href, linkLabel }) => (
          <details
            key={question}
            className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <summary className="cursor-pointer list-inside px-4 py-3.5 text-sm font-semibold text-zinc-900 transition hover:text-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:text-white dark:focus-visible:ring-offset-zinc-900">
              {question}
            </summary>
            <div className="space-y-2 px-4 pb-4 text-sm leading-7 text-zinc-600 dark:text-zinc-400">
              {answer}
              <p>
                <Link href={href} className={infoLinkClassName}>
                  {linkLabel}
                </Link>
              </p>
            </div>
          </details>
        ))}
      </div>
    </InfoPageShell>
  );
}
