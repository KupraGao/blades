"use client";

import Image from "next/image";
import Link from "next/link";
import { Facebook, Instagram, Youtube } from "lucide-react";

import { useLanguage } from "@/context/LanguageContext";
import {
  STORE_CONTACT,
  getStoreAddressLines,
  getStoreMapsDirectionsUrl,
} from "@/lib/storefront/contact";

const footerLinkClassName =
  "inline-flex min-h-11 items-center text-left text-sm text-zinc-600 transition hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:text-zinc-400 dark:hover:text-white dark:focus-visible:ring-offset-zinc-950";

const socialLinkClassName =
  "inline-flex h-10 w-10 items-center justify-center rounded-full border border-zinc-300 text-zinc-600 transition hover:border-brand-gold hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:border-white/15 dark:text-zinc-400 dark:hover:border-brand-gold dark:hover:text-white dark:focus-visible:ring-offset-zinc-950";

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .56.04.82.12v-3.4a6.37 6.37 0 0 0-.82-.05A6.34 6.34 0 0 0 3.16 15.5a6.34 6.34 0 0 0 6.33 6.34 6.34 6.34 0 0 0 6.34-6.34V8.69a8.18 8.18 0 0 0 4.76 1.52V6.76a4.85 4.85 0 0 1-1-.07z" />
    </svg>
  );
}

function FooterNavList({
  items,
}: {
  items: { href: string; label: string }[];
}) {
  return (
    <ul className="mt-4 space-y-1">
      {items.map((item) => (
        <li key={item.href}>
          <Link href={item.href} className={footerLinkClassName}>
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const SOCIAL_LINKS = [
  {
    href: "https://www.facebook.com/blades.ge",
    labelKey: "footerSocialFacebook" as const,
    Icon: Facebook,
  },
  {
    href: "https://www.instagram.com/blades.ge/",
    labelKey: "footerSocialInstagram" as const,
    Icon: Instagram,
  },
  {
    href: "https://www.youtube.com/@Bladesge",
    labelKey: "footerSocialYoutube" as const,
    Icon: Youtube,
  },
  {
    href: "https://www.tiktok.com/@blades.ge",
    labelKey: "footerSocialTikTok" as const,
    Icon: TikTokIcon,
  },
];

export function Footer() {
  const { t, language } = useLanguage();
  const addressLines = getStoreAddressLines(language);
  const mapsUrl = getStoreMapsDirectionsUrl();

  return (
    <footer className="border-t border-zinc-200 bg-zinc-200 dark:border-white/10 dark:bg-black/50">
      <div className="container-page grid gap-8 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_auto] lg:gap-8">
        <div className="text-left">
          <Link
            href="/"
            aria-label={t.logoHomeAria}
            className="inline-flex items-center justify-center rounded-lg border border-black bg-white px-2.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 dark:border-transparent"
          >
            <Image
              src="/images/footer-logo.png"
              alt={t.logoAlt}
              width={320}
              height={75}
              className="h-auto w-[150px] object-contain sm:w-[180px] lg:w-[230px] xl:w-[240px]"
            />
          </Link>

          <ul className="mt-4 space-y-2 text-left text-sm text-zinc-600 dark:text-zinc-400">
            <li>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 w-full flex-col items-start py-1 text-left text-sm leading-6 text-zinc-600 transition hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:text-zinc-400 dark:hover:text-white dark:focus-visible:ring-offset-zinc-950"
              >
                {addressLines.map((line) => (
                  <span key={line} className="block w-full text-left">
                    {line}
                  </span>
                ))}
              </a>
            </li>
            {STORE_CONTACT.phones.map((phone) => (
              <li key={phone.tel}>
                <a href={`tel:${phone.tel}`} className={footerLinkClassName}>
                  {phone.display}
                </a>
              </li>
            ))}
            <li>
              <a
                href={`mailto:${STORE_CONTACT.publicEmail}`}
                className={footerLinkClassName}
              >
                {STORE_CONTACT.publicEmail}
              </a>
            </li>
            <li>{t.storeHours.replace("{hours}", STORE_CONTACT.hours)}</li>
          </ul>
        </div>

        <nav aria-label={t.footerCustomerServiceTitle}>
          <h2 className="font-bold text-zinc-900 dark:text-white">
            {t.footerCustomerServiceTitle}
          </h2>
          <FooterNavList
            items={[
              { href: "/delivery", label: t.navDelivery },
              { href: "/returns", label: t.navReturns },
              { href: "/payment-methods", label: t.navPaymentMethods },
              { href: "/faq", label: t.navFaq },
            ]}
          />
        </nav>

        <nav aria-label={t.footerLegalTitle}>
          <h2 className="font-bold text-zinc-900 dark:text-white">
            {t.footerLegalTitle}
          </h2>
          <FooterNavList
            items={[
              { href: "/privacy", label: t.navPrivacy },
              { href: "/terms", label: t.navTerms },
              { href: "/withdrawal", label: t.navWithdrawal },
            ]}
          />
        </nav>

        <nav aria-label={t.footerFollowUs} className="sm:col-span-2 lg:col-span-1">
          <h2 className="font-bold text-zinc-900 dark:text-white">
            {t.footerFollowUs}
          </h2>
          <ul className="mt-4 flex flex-wrap items-center gap-3">
            {SOCIAL_LINKS.map(({ href, labelKey, Icon }) => (
              <li key={href}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t[labelKey]}
                  className={socialLinkClassName}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-zinc-200 py-5 dark:border-white/10">
        <div className="container-page text-left text-sm text-zinc-600 dark:text-zinc-500">
          {t.copyright}
        </div>
      </div>
    </footer>
  );
}
