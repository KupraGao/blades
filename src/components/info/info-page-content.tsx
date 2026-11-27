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

function ComplaintInformation() {
  const { t, language } = useLanguage();

  return (
    <>
      <div>
        <p>{t.complaintEmailLabel}</p>
        <PublicEmailLink />
      </div>
      <p>{t.complaintRightsBody}</p>
      <p>
        <a
          href={`https://gcca.gov.ge/index.php?lng=${language === "ka" ? "geo" : "eng"}&m=401`}
          className={infoLinkClassName}
        >
          {t.complaintAgencyLink}
        </a>
      </p>
    </>
  );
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
    <InfoPageShell title={t.returnsTitle}>
      <InfoSection title={t.returnsRightTitle}>
        <p>{t.returnsRightBody}</p>
        <p>{t.returnsNoticeBody}</p>
        <p>
          <Link href="/withdrawal" className={infoLinkClassName}>
            {t.navWithdrawal}
          </Link>
        </p>
        <p><PublicEmailLink /></p>
        <p><StoreAddress /></p>
        <p>{t.returnsSendBody}</p>
      </InfoSection>

      <InfoSection title={t.returnsRefundTitle}>
        <p>{t.returnsRefundBody}</p>
        <p>{t.returnsValueBody}</p>
      </InfoSection>

      <InfoSection title={t.returnsExceptionsTitle}>
        <p>{t.returnsExceptionsBody}</p>
        <p>{t.returnsExtendedBody}</p>
      </InfoSection>

      <InfoSection title={t.returnsInStoreTitle}>
        <p>{t.returnsInStoreBody}</p>
      </InfoSection>

      <InfoSection title={t.returnsDefectTitle}>
        <p>{t.returnsDefectBody}</p>
        <p>{t.returnsDefectPeriodBody}</p>
      </InfoSection>

      <InfoSection title={t.returnsContactTitle}>
        <ComplaintInformation />
      </InfoSection>
    </InfoPageShell>
  );
}

export function PrivacyPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.privacyTitle} intro={t.privacyIntro}>
      <InfoSection title={t.privacyDataTitle}>
        <p>{t.privacyDataBody}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.privacyDataName}</li>
          <li>{t.privacyDataEmail}</li>
          <li>{t.privacyDataPhone}</li>
          <li>{t.privacyDataAddress}</li>
          <li>{t.privacyDataAccount}</li>
          <li>{t.privacyDataProfile}</li>
          <li>{t.privacyDataOrders}</li>
          <li>{t.privacyDataGuest}</li>
          <li>{t.privacyDataRecovery}</li>
        </ul>
        <p>{t.privacyPasswordsBody}</p>
      </InfoSection>

      <InfoSection title={t.privacyPurposeTitle}>
        <p>{t.privacyPurposeBody}</p>
      </InfoSection>

      <InfoSection title={t.privacyProvidersTitle}>
        <p>{t.privacyProvidersBody}</p>
      </InfoSection>

      <InfoSection title={t.privacySecurityTitle}>
        <p>{t.privacySecurityBody}</p>
      </InfoSection>

      <InfoSection title={t.privacyRightsTitle}>
        <p>{t.privacyRightsBody}</p>
      </InfoSection>

      <InfoSection title={t.privacyContactTitle}>
        <p>{t.privacyContactBody}</p>
        <p>
          <PublicEmailLink />
        </p>
      </InfoSection>
    </InfoPageShell>
  );
}

export function TermsPageContent() {
  const { t } = useLanguage();

  return (
    <InfoPageShell title={t.termsTitle}>
      <InfoSection title={t.termsIdentityTitle}>
        <TraderDetails />
        <p>{t.termsScopeBody}</p>
      </InfoSection>

      <InfoSection title={t.termsProductsTitle}>
        <p>{t.termsProductsBody}</p>
        <p>{t.termsOrderingBody}</p>
        <Link href="/privacy" className={infoLinkClassName}>
          {t.navPrivacy}
        </Link>
      </InfoSection>

      <InfoSection title={t.termsOrderInfoTitle}>
        <p>{t.termsOrderInfoBody}</p>
        <PublicEmailLink />
      </InfoSection>

      <InfoSection title={t.termsPaymentTitle}>
        <p>{t.termsPaymentBody}</p>
        <p>{t.termsClassifiedGoodsBody}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/payment-methods" className={infoLinkClassName}>
            {t.navPaymentMethods}
          </Link>
          <Link href="/delivery" className={infoLinkClassName}>
            {t.navDelivery}
          </Link>
        </p>
      </InfoSection>

      <InfoSection title={t.termsWithdrawalTitle}>
        <p>{t.termsWithdrawalBody}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/returns" className={infoLinkClassName}>
            {t.navReturns}
          </Link>
          <Link href="/withdrawal" className={infoLinkClassName}>
            {t.navWithdrawal}
          </Link>
        </p>
      </InfoSection>

      <InfoSection title={t.termsContactTitle}>
        <p>{t.termsContactBody}</p>
        <ComplaintInformation />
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
