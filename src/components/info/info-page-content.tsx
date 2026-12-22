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
import { withdrawalNotice } from "@/lib/storefront/withdrawal-notice";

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

export function ReturnsPageContent() {
  const { t, language } = useLanguage();
  const subject = encodeURIComponent(t.withdrawalNoticeTitle);
  const body = encodeURIComponent(withdrawalNotice(language, "email"));
  const email = `mailto:${STORE_CONTACT.publicEmail}?subject=${subject}&body=${body}`;

  return (
    <InfoPageShell title={t.returnsTitle} intro={t.legalPurchaseIntro}>
      <nav aria-label={t.navReturns} className="flex flex-wrap gap-x-5 gap-y-2">
        <a href="#delivery" className={infoLinkClassName}>{t.legalPurchaseDeliveryTitle}</a>
        <a href="#returns" className={infoLinkClassName}>{t.legalPurchaseReturnTitle}</a>
        <a href="#withdrawal" className={infoLinkClassName}>{t.navWithdrawal}</a>
      </nav>

      <InfoSection id="purchase" title={t.legalPurchaseBuyTitle}>
        <InfoParagraphs text={t.legalPurchaseBuyBody} />
      </InfoSection>

      <InfoSection id="delivery" title={t.legalPurchaseDeliveryTitle}>
        <InfoParagraphs text={t.legalPurchaseDeliveryBody} />
        <p><StoreAddress /></p>
        <p>{t.storeHours.replace("{hours}", STORE_CONTACT.hours)}</p>
      </InfoSection>

      <InfoSection id="returns" title={t.legalPurchaseReturnTitle}>
        <InfoParagraphs text={t.legalPurchaseReturnBody} />
        <p>
          <a href="#withdrawal" className={infoLinkClassName}>
            {t.navWithdrawal}
          </a>
        </p>
      </InfoSection>

      <InfoSection title={t.legalPurchaseRefundTitle}>
        <InfoParagraphs text={t.legalPurchaseRefundBody} />
      </InfoSection>

      <InfoSection title={t.legalPurchaseStoreTitle}>
        <InfoParagraphs text={t.legalPurchaseStoreBody} />
      </InfoSection>

      <InfoSection id="defects" title={t.legalPurchaseDefectTitle}>
        <InfoParagraphs text={t.legalPurchaseDefectBody} />
        <p><PublicEmailLink /></p>
      </InfoSection>

      <InfoSection id="withdrawal" title={t.withdrawalTitle}>
        <p>{t.withdrawalIntro}</p>
        <p className="whitespace-pre-line break-words rounded-xl border border-zinc-300 p-4 dark:border-zinc-700 sm:p-6">
          {withdrawalNotice(language)}
        </p>
        <p className="print:hidden">
          <a href={email} className={infoLinkClassName}>{t.withdrawalEmail}</a>
        </p>
      </InfoSection>

      <InfoSection title={t.legalPurchaseContactTitle}>
        <StoreContactDetails />
        <p><Link href="/terms" className={infoLinkClassName}>{t.navTerms}</Link></p>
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
        <TraderDetails />
      </InfoSection>

      <InfoSection title={t.legalPrivacyKindsTitle}>
        <InfoParagraphs text={t.legalPrivacyKindsBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacyPurposeTitle}>
        <InfoParagraphs text={t.legalPrivacyPurposeBody} />
      </InfoSection>

      <InfoSection title={t.legalPrivacySourcesTitle}>
        <InfoParagraphs text={t.legalPrivacySourcesBody} />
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

      <InfoSection title={t.legalPrivacyRightsTitle}>
        <InfoParagraphs text={t.legalPrivacyRightsBody} />
      </InfoSection>

      <InfoSection title={t.privacyContactTitle}>
        <p>{t.legalPrivacyContactBody}</p>
        <p><StoreAddress /></p>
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
        <nav aria-label={t.termsTitle} className="flex flex-col items-start gap-2">
          <Link href="/privacy" className={infoLinkClassName}>{t.legalAnnexPrivacy}</Link>
          <Link href="/returns" className={infoLinkClassName}>{t.legalAnnexPurchase}</Link>
        </nav>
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
      href: "/returns#purchase",
      linkLabel: t.navPaymentMethods,
    },
    {
      question: t.faqQDelivery,
      answer: <p>{t.faqADelivery}</p>,
      href: "/returns#delivery",
      linkLabel: t.navDelivery,
    },
    {
      question: t.faqQReturns,
      answer: <p>{t.faqAReturns}</p>,
      href: "/returns#returns",
      linkLabel: t.navReturns,
    },
    {
      question: t.faqQDefect,
      answer: <p>{t.faqADefect}</p>,
      href: "/returns#defects",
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
      <div className="space-y-4 sm:space-y-5">
        {items.map(({ question, answer, href, linkLabel }) => (
          <details
            key={question}
            className="group rounded-xl border border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-lg font-bold leading-7 text-zinc-950 marker:content-none transition hover:text-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:text-zinc-50 dark:focus-visible:ring-offset-zinc-900 sm:px-6 sm:py-5 sm:text-xl [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1 break-words">{question}</span>
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-zinc-700 transition-transform duration-200 group-open:rotate-180 dark:text-zinc-200"
              >
                <path
                  d="M5 7.5 10 12.5 15 7.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </summary>
            <div className="space-y-3 border-t border-zinc-200 px-5 pb-5 pt-4 text-base leading-8 text-zinc-800 dark:border-zinc-700 dark:text-zinc-200 sm:px-6 sm:pb-6">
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
