"use client";

import { ArrowUpRight } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Props = {
  src: string;
  isShorts: boolean;
  brandName: string;
  productName: string;
};

const CHANNEL_URL = "https://www.youtube.com/@Bladesge";

export default function ProductReviewEmbed({
  src,
  isShorts,
  brandName,
  productName,
}: Props) {
  const { t } = useLanguage();

  if (isShorts) {
    return (
      <div className="flex w-full flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 xl:grid xl:h-[450px] xl:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex w-full justify-center bg-black xl:h-full xl:justify-start">
          <iframe
            width="100%"
            src={src}
            title={t.videoReview}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="aspect-[9/16] max-h-[70svh] w-[39.375svh] max-w-full sm:max-w-[360px] xl:max-h-none xl:h-full xl:w-auto xl:max-w-none"
          />
        </div>

        <div className="relative flex min-h-[220px] min-w-0 flex-col items-center justify-center overflow-hidden border-t border-brand-gold/30 bg-white px-5 py-7 text-center dark:bg-zinc-950 sm:px-8 xl:min-h-0 xl:border-l xl:border-t-0 xl:px-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(214,168,79,0.08),transparent_72%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:repeating-linear-gradient(135deg,rgba(9,9,11,0.45)_0px,rgba(9,9,11,0.45)_1px,transparent_1px,transparent_10px)] dark:opacity-[0.055] dark:[background-image:repeating-linear-gradient(135deg,rgba(214,168,79,0.35)_0px,rgba(214,168,79,0.35)_1px,transparent_1px,transparent_10px)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-5 sm:inset-7"
          >
            <span className="absolute left-0 top-0 h-5 w-5 border-l border-t border-brand-gold/50" />
            <span className="absolute right-0 top-0 h-5 w-5 border-r border-t border-brand-gold/50" />
            <span className="absolute bottom-0 left-0 h-5 w-5 border-b border-l border-brand-gold/50" />
            <span className="absolute bottom-0 right-0 h-5 w-5 border-b border-r border-brand-gold/50" />
          </div>

          <div className="relative z-10 flex w-full max-w-[28rem] flex-col items-center gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-brand-gold sm:text-xs">
              BLADES.GE
            </p>

            <div
              aria-hidden="true"
              className="flex w-24 items-center gap-2 text-brand-gold/70"
            >
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-brand-gold/70" />
              <span className="h-1 w-1 rotate-45 border border-brand-gold/70" />
              <span className="h-px flex-1 bg-gradient-to-l from-transparent to-brand-gold/70" />
            </div>

            {brandName ? (
              <p className="max-w-full break-words text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500 dark:text-zinc-400 sm:text-xs">
                {brandName}
              </p>
            ) : null}

            {productName ? (
              <h3 className="min-w-0 break-words font-serif text-2xl font-bold leading-[1.08] tracking-tight text-zinc-900 dark:text-zinc-100 sm:text-3xl">
                {productName}
              </h3>
            ) : null}

            <span
              aria-hidden="true"
              className="h-px w-16 bg-gradient-to-r from-transparent via-brand-gold/65 to-transparent"
            />

            <a
              href={CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex max-w-full items-center justify-center gap-2 border border-brand-gold/55 px-5 py-2.5 text-center text-xs font-semibold tracking-wide text-zinc-700 transition-colors hover:border-brand-gold hover:bg-brand-gold/10 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-4 focus-visible:ring-offset-white dark:text-zinc-300 dark:hover:text-white dark:focus-visible:ring-offset-zinc-950 sm:text-sm"
            >
              <span className="break-words">{t.youtubeChannelCta}</span>
              <ArrowUpRight
                aria-hidden="true"
                size={16}
                className="shrink-0 text-brand-gold transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              />
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <iframe
      width="100%"
      height="450"
      src={src}
      title={t.videoReview}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
      className="aspect-video w-full"
    />
  );
}
