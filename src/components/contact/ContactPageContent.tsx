"use client";

import { useRef, useState, type FormEvent } from "react";
import { ExternalLink, Mail, MapPin, Phone } from "lucide-react";

import { submitContactMessage } from "@/actions/contact/submit-contact-message";
import { useLanguage } from "@/context/LanguageContext";
import { contactDraftUrl, prepareContactMessage } from "@/lib/storefront/contact-message";
import {
  STORE_CONTACT,
  getStoreAddressLines,
  getStoreMapsDirectionsUrl,
  getStoreMapsEmbedUrl,
} from "@/lib/storefront/contact";

const inputClassName =
  "w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-brand-gold/30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:placeholder:text-zinc-500";

const linkClassName =
  "font-medium text-zinc-900 transition hover:text-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:text-white dark:focus-visible:ring-offset-zinc-900";

const cardClassName =
  "flex h-full flex-col rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:p-7";

export function ContactPageContent({ directMailAvailable }: { directMailAvailable: boolean }) {
  const { t, language } = useLanguage();
  const addressLines = getStoreAddressLines(language);
  const mapsUrl = getStoreMapsDirectionsUrl();
  const mapsEmbedUrl = getStoreMapsEmbedUrl();
  const addressSummary = addressLines.join(" • ");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [company, setCompany] = useState("");
  const [draftMode, setDraftMode] = useState(!directMailAvailable);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const sendLock = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (sendLock.current || isSending) return;

    setStatus("idle");
    setFeedback(null);
    const input = { fullName, email, phone, message, company };
    if (draftMode) {
      const prepared = prepareContactMessage(input);
      if (!prepared.success) {
        setStatus("error");
        setFeedback(t[prepared.errorKey]);
        return;
      }
      window.location.assign(contactDraftUrl(prepared.message));
      return;
    }

    sendLock.current = true;
    setIsSending(true);
    try {
      const result = await submitContactMessage(input);

      if (result.status === "sent") {
        setFullName("");
        setEmail("");
        setPhone("");
        setMessage("");
        setCompany("");
        setStatus("success");
        setFeedback(t.contactFormSuccess);
        return;
      }

      if (result.status === "draft_available") {
        setDraftMode(true);
        return;
      }

      setStatus("error");
      setFeedback(t[result.errorKey]);
    } catch {
      setStatus("error");
      setFeedback(t.contactFormSendUnconfirmed);
    } finally {
      sendLock.current = false;
      setIsSending(false);
    }
  }

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Hero / intro */}
      <header className="max-w-2xl max-[459px]:pr-12">
        <p className="small-label">{t.contact}</p>
        <h1 className="mt-2 font-serif text-3xl font-bold tracking-tight text-zinc-900 dark:text-white sm:text-4xl">
          {t.contactPageTitle}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-7 text-zinc-600 dark:text-zinc-400 sm:text-base">
          {t.contactPageDescription}
        </p>
      </header>

      {/* Info + form */}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-stretch lg:gap-6">
        <section
          aria-labelledby="contact-info-heading"
          className={cardClassName}
        >
          <h2
            id="contact-info-heading"
            className="font-serif text-xl font-bold text-zinc-900 dark:text-white"
          >
            {t.contactInfoTitle}
          </h2>

          <ul className="mt-6 flex flex-1 flex-col justify-between gap-6">
            <li className="flex gap-4">
              <span
                className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                aria-hidden
              >
                <MapPin size={18} />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {t.contactAddressLabel}
                </p>
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${linkClassName} mt-1.5 block text-sm leading-6`}
                >
                  {addressLines.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </a>
              </div>
            </li>

            {STORE_CONTACT.phones.map((phone) => (
              <li key={phone.tel} className="flex gap-4">
                <span
                  className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                  aria-hidden
                >
                  <Phone size={18} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {t.contactPhone1Label}
                  </p>
                  <a
                    href={`tel:${phone.tel}`}
                    className={`${linkClassName} mt-1.5 block text-base tracking-wide`}
                  >
                    {phone.display}
                  </a>
                </div>
              </li>
            ))}

            <li className="flex gap-4">
              <span
                className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                aria-hidden
              >
                <Mail size={18} />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {t.contactEmailLabel}
                </p>
                <a
                  href={`mailto:${STORE_CONTACT.publicEmail}`}
                  className={`${linkClassName} mt-1.5 block break-all text-sm`}
                >
                  {STORE_CONTACT.publicEmail}
                </a>
              </div>
            </li>
            <li className="pl-14 text-sm leading-6">
              <p>{t.storeHours.replace("{hours}", STORE_CONTACT.hours)}</p>
              <p>{STORE_CONTACT.traderName[language]}</p>
              <p>{t.traderIdLabel} {STORE_CONTACT.traderId}</p>
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="contact-form-heading"
          className={cardClassName}
        >
          <h2
            id="contact-form-heading"
            className="font-serif text-xl font-bold text-zinc-900 dark:text-white"
          >
            {t.contactFormTitle}
          </h2>

          <form
            className="relative mt-6 flex flex-1 flex-col gap-3.5"
            onSubmit={handleSubmit}
            noValidate
          >
            {draftMode && (
              <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
                {t.contactFormDraftHint}
              </p>
            )}
            <div
              className="absolute -left-[10000px] h-0 w-0 overflow-hidden"
              aria-hidden="true"
            >
              <label htmlFor="contact-company">Company</label>
              <input
                id="contact-company"
                name="company"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={company}
                onChange={(event) => setCompany(event.target.value)}
              />
            </div>

            <div>
              <label htmlFor="contact-full-name" className="sr-only">
                {t.contactFormFullName}
              </label>
              <input
                id="contact-full-name"
                name="fullName"
                type="text"
                autoComplete="name"
                placeholder={t.contactFormFullName}
                aria-label={t.contactFormFullName}
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                disabled={isSending}
                maxLength={120}
                className={inputClassName}
              />
            </div>

            <div>
              <label htmlFor="contact-email" className="sr-only">
                {t.contactFormEmail}
              </label>
              <input
                id="contact-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder={t.contactFormEmail}
                aria-label={t.contactFormEmail}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={isSending}
                maxLength={254}
                className={inputClassName}
              />
            </div>

            <div>
              <label htmlFor="contact-phone" className="sr-only">
                {t.contactFormPhone}
              </label>
              <input
                id="contact-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder={t.contactFormPhone}
                aria-label={t.contactFormPhone}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={isSending}
                maxLength={40}
                className={inputClassName}
              />
            </div>

            <div className="flex flex-1 flex-col">
              <label htmlFor="contact-message" className="sr-only">
                {t.contactFormMessage}
              </label>
              <textarea
                id="contact-message"
                name="message"
                rows={5}
                placeholder={t.contactFormMessage}
                aria-label={t.contactFormMessage}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                disabled={isSending}
                maxLength={4000}
                className={`${inputClassName} min-h-[8.5rem] flex-1 resize-y`}
              />
            </div>

            {feedback ? (
              <p
                role="status"
                aria-live="polite"
                className={
                  status === "success"
                    ? "text-sm font-medium text-emerald-700 dark:text-emerald-400"
                    : "text-sm font-medium text-red-600 dark:text-red-400"
                }
              >
                {feedback}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={isSending}
              aria-busy={isSending}
              className="mt-1 inline-flex w-full items-center justify-center rounded-xl bg-zinc-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-gold hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-brand-gold dark:focus-visible:ring-offset-zinc-900 sm:w-auto sm:min-w-[12rem]"
            >
              {isSending ? t.contactFormSending : draftMode ? t.contactFormOpenDraft : t.contactFormSubmit}
            </button>
          </form>
        </section>
      </div>

      {/* Store location + map */}
      <section
        aria-labelledby="contact-store-heading"
        className="space-y-5"
      >
        <div className="mx-auto max-w-2xl text-center">
          <h2
            id="contact-store-heading"
            className="font-serif text-xl font-bold text-zinc-900 dark:text-white sm:text-2xl"
          >
            {t.contactStoreTitle}
          </h2>
          <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400 sm:text-base">
            {addressSummary}
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-zinc-200 shadow-sm dark:border-zinc-800">
          <iframe
            title={t.contactMapIframeTitle}
            src={mapsEmbedUrl}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
            className="block h-[16rem] w-full border-0 sm:h-[20rem] lg:h-[24rem]"
          />
        </div>

        <div className="flex justify-center">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-zinc-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-brand-gold hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 focus-visible:ring-offset-2 dark:bg-white dark:text-black dark:hover:bg-brand-gold dark:focus-visible:ring-offset-zinc-900"
          >
            {t.contactGetDirections}
            <ExternalLink size={16} aria-hidden />
          </a>
        </div>
      </section>
    </div>
  );
}
