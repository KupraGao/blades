"use client";

import Link from "next/link";
import { Printer } from "lucide-react";

import { InfoPageShell, InfoSection, infoLinkClassName } from "@/components/info/InfoPageShell";
import { useLanguage } from "@/context/LanguageContext";
import { STORE_CONTACT, getStoreAddress } from "@/lib/storefront/contact";

import styles from "./withdrawal-form.module.css";

export function WithdrawalFormContent() {
  const { t, language } = useLanguage();
  const fields = [
    ["order-date", t.withdrawalOrderDate],
    ["receipt-date", t.withdrawalReceiptDate],
    ["consumer-name", t.withdrawalConsumerName],
    ["consumer-address", t.withdrawalConsumerAddress],
    ["signature", t.withdrawalSignature],
    ["form-date", t.withdrawalFormDate],
  ];

  return (
    <div className={styles.page}>
      <InfoPageShell title={t.withdrawalTitle} intro={t.withdrawalIntro}>
        <div className={styles.control}>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 font-medium text-zinc-900 transition hover:border-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
          >
            <Printer size={18} aria-hidden="true" />
            {t.withdrawalPrint}
          </button>
        </div>

        <InfoSection title={t.withdrawalRecipientTitle}>
          <address className="not-italic">
            <p>{STORE_CONTACT.traderName[language]}, Blades.ge</p>
            <p>{getStoreAddress(language)}</p>
            <a href={`mailto:${STORE_CONTACT.publicEmail}`} className={infoLinkClassName}>
              {STORE_CONTACT.publicEmail}
            </a>
          </address>
        </InfoSection>

        <InfoSection title={t.withdrawalNoticeTitle}>
          <p>{t.withdrawalNoticeBody}</p>
          <ul className="space-y-3">
            {fields.map(([key, label]) => (
              <li key={key} className={styles.field}>
                {label}
                <span
                  aria-hidden="true"
                  className="block h-5 w-full border-b border-zinc-400 dark:border-zinc-600"
                />
              </li>
            ))}
          </ul>
          <p>{t.withdrawalSendBody}</p>
          <p className={styles.control}>
            <Link href="/returns" className={infoLinkClassName}>
              {t.navReturns}
            </Link>
          </p>
        </InfoSection>
      </InfoPageShell>
    </div>
  );
}
