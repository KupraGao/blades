"use client";
import Image from "next/image";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import useEmblaCarousel from "embla-carousel-react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { useLanguage } from "@/context/LanguageContext";
import { pickLocalizedText } from "@/lib/promo/localized-text";
import { isInternalAppPath } from "@/lib/promo/validate-link-url";
import type { StorefrontPromoBanner } from "@/lib/promo/types";

export const PROMO_AUTOPLAY_INTERVAL_MS = 5000;

type EmblaApi = NonNullable<ReturnType<typeof useEmblaCarousel>[1]>;

type PromoSliderProps = {
  banners: StorefrontPromoBanner[];
  /** Stretch to the grid row when Sale slider is beside this frame. */
  fillHeight?: boolean;
};

function frameClass(fillHeight: boolean) {
  return fillHeight
    ? "aspect-[16/9] lg:aspect-auto lg:h-full"
    : "aspect-[16/9]";
}


function BannerSlide({
  banner,
  fillHeight,
  language,
  accessibleName,
  reserveDots = false,
  isInitial = false,
  loadImage = false,
}: {
  banner: StorefrontPromoBanner;
  fillHeight: boolean;
  language: "ka" | "en";
  accessibleName: string;
  reserveDots?: boolean;
  isInitial?: boolean;
  loadImage?: boolean;
}) {
  const title = pickLocalizedText(
    banner.title_ka,
    banner.title_en,
    language,
  );

  const subtitle = pickLocalizedText(
    banner.subtitle_ka,
    banner.subtitle_en,
    language,
  );

  const href =
    banner.link_url && isInternalAppPath(banner.link_url)
      ? banner.link_url
      : null;

  const shouldRenderImage = isInitial || loadImage;

  const media = (
    <>
      {shouldRenderImage ? (
        <Image
          src={banner.imageUrl}
          alt={href ? "" : title || ""}
          fill
          sizes="(max-width: 1024px) 100vw, 70vw"
          unoptimized
          fetchPriority={isInitial ? "high" : "low"}
          loading={isInitial ? "eager" : "lazy"}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}

      {title || subtitle ? (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent px-4 pt-12 sm:px-6 ${
            reserveDots ? "pb-10 sm:pb-12" : "pb-5 sm:pb-6"
          }`}
        >
          {title ? (
            <p className="max-w-xl rounded-lg bg-black/90 px-4 py-3 font-serif text-lg font-bold text-white sm:text-2xl">
              {title}
            </p>
          ) : null}

          {subtitle ? (
            <p className="mt-1 max-w-xl text-sm text-white/85 sm:text-base">
              {subtitle}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );

  const className = `relative block w-full min-w-0 overflow-hidden ${frameClass(fillHeight)}`;

  if (href) {
    return (
      <Link
        href={href}
        className={`${className} outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50`}
        aria-label={accessibleName}
      >
        {media}
      </Link>
    );
  }

  return <div className={className}>{media}</div>;
}


export function PromoSlider({
  banners,
  fillHeight = false,
}: PromoSliderProps) {
  const { t, language } = useLanguage();

  if (banners.length === 0) {
    return null;
  }

  const slideName = (banner: StorefrontPromoBanner) =>
    pickLocalizedText(banner.title_ka, banner.title_en, language) ||
    t.promoBanner;

  const surface = `relative w-full min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 dark:border-white/10 dark:bg-zinc-900 ${frameClass(fillHeight)}`;

  if (banners.length === 1) {
    return (
      <div role="region" aria-label={t.promoBanner} className={surface}>
        <BannerSlide
          banner={banners[0]}
          fillHeight={fillHeight}
          language={language}
          accessibleName={slideName(banners[0])}
          isInitial
        />
      </div>
    );
  }

  return (
    <PromoCarousel
      key={banners.map((banner) => banner.id).join("-")}
      banners={banners}
      fillHeight={fillHeight}
      surface={surface}
    />
  );
}

function PromoCarousel({
  banners,
  fillHeight,
  surface,
}: {
  banners: StorefrontPromoBanner[];
  fillHeight: boolean;
  surface: string;
}) {
  const { t, language } = useLanguage();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [documentHidden, setDocumentHidden] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [autoplayReady, setAutoplayReady] = useState(false);
  const [interactionNonce, setInteractionNonce] = useState(0);
  const [loadedIndexes, setLoadedIndexes] = useState(() => new Set([0]));

  const timerRef = useRef<number | null>(null);

  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: "start",
    loop: true,
    watchDrag: true,
  });
  const [trackedApi, setTrackedApi] = useState<EmblaApi | null>(null);

  const syncState = useCallback(() => {
    if (!emblaApi) return;
    setSelectedIndex(emblaApi.selectedScrollSnap());
  }, [emblaApi]);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const bumpInteraction = useCallback(() => {
    setInteractionNonce((value) => value + 1);
  }, []);

  const unlockIndexes = useCallback((...indexes: number[]) => {
    setLoadedIndexes((prev) => {
      let changed = false;
      const next = new Set(prev);

      for (const index of indexes) {
        if (index >= 0 && index < banners.length && !next.has(index)) {
          next.add(index);
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, [banners.length]);

  useEffect(() => {
    if (!emblaApi) return;

    emblaApi.on("select", syncState);
    emblaApi.on("reInit", syncState);

    return () => {
      emblaApi.off("select", syncState);
      emblaApi.off("reInit", syncState);
    };
  }, [emblaApi, syncState]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => {
      setPrefersReducedMotion(media.matches);
      setAutoplayReady(true);
    };

    syncMotion();
    media.addEventListener("change", syncMotion);

    return () => {
      media.removeEventListener("change", syncMotion);
    };
  }, []);

  useEffect(() => {
    const syncVisibility = () => {
      setDocumentHidden(document.hidden);
    };

    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);

    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  const autoplayPaused =
    !autoplayReady ||
    prefersReducedMotion ||
    hovering ||
    focused ||
    documentHidden;

  const bannerIds = banners.map((banner) => banner.id).join("-");

  useEffect(() => {
    clearTimer();

    if (!emblaApi || autoplayPaused) {
      return clearTimer;
    }

    timerRef.current = window.setTimeout(() => {
      emblaApi.scrollNext();
    }, PROMO_AUTOPLAY_INTERVAL_MS);

    return clearTimer;
  }, [
    emblaApi,
    autoplayPaused,
    selectedIndex,
    interactionNonce,
    bannerIds,
    clearTimer,
  ]);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  useEffect(() => {
    if (!emblaApi || banners.length < 2) return;

    const unlockNeighbors = () => {
      const count = banners.length;
      const current = emblaApi.selectedScrollSnap();
      unlockIndexes((current - 1 + count) % count, (current + 1) % count);
    };

    emblaApi.on("pointerDown", unlockNeighbors);

    return () => {
      emblaApi.off("pointerDown", unlockNeighbors);
    };
  }, [emblaApi, banners.length, unlockIndexes]);

  if (emblaApi && trackedApi !== emblaApi) {
    setTrackedApi(emblaApi);
    setSelectedIndex(emblaApi.selectedScrollSnap());
  }

  const bannerCount = banners.length;
  if (bannerCount >= 2) {
    const upcoming = (selectedIndex + 1) % bannerCount;
    if (
      selectedIndex >= 0 &&
      selectedIndex < bannerCount &&
      (!loadedIndexes.has(selectedIndex) || !loadedIndexes.has(upcoming))
    ) {
      const nextLoaded = new Set(loadedIndexes);
      nextLoaded.add(selectedIndex);
      nextLoaded.add(upcoming);
      setLoadedIndexes(nextLoaded);
    }
  }

  const slideName = (banner: StorefrontPromoBanner) =>
    pickLocalizedText(banner.title_ka, banner.title_en, language) ||
    t.promoBanner;

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={t.promoBanner}
      className={surface}
      onPointerEnter={() => setHovering(true)}
      onPointerLeave={() => setHovering(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) {
          return;
        }
        setFocused(false);
      }}
    >
      <div ref={emblaRef} className="h-full min-h-0 min-w-0 overflow-hidden">
        <div className="flex h-full min-w-0">
          {banners.map((banner, index) => (
            <div
              key={banner.id}
              className="min-h-0 min-w-0 flex-[0_0_100%] self-stretch"
            >
              <BannerSlide
                banner={banner}
                fillHeight={fillHeight}
                language={language}
                accessibleName={slideName(banner)}
                reserveDots
                isInitial={index === 0}
                loadImage={loadedIndexes.has(index)}
              />
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        aria-label={t.previous}
        title={t.previous}
        onClick={() => {
          const count = banners.length;
          unlockIndexes(
            (selectedIndex - 1 + count) % count,
            (selectedIndex + 1) % count,
          );
          emblaApi?.scrollPrev();
          bumpInteraction();
        }}
        className="absolute left-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/45 text-white transition hover:border-brand-gold hover:text-brand-gold"
      >
        <ChevronLeft size={18} />
      </button>

      <button
        type="button"
        aria-label={t.next}
        title={t.next}
        onClick={() => {
          unlockIndexes((selectedIndex + 1) % banners.length);
          emblaApi?.scrollNext();
          bumpInteraction();
        }}
        className="absolute right-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/45 text-white transition hover:border-brand-gold hover:text-brand-gold"
      >
        <ChevronRight size={18} />
      </button>

      <div className="absolute bottom-3 left-0 right-0 z-10 flex justify-center gap-2">
        {banners.map((banner, index) => {
          const selected = index === selectedIndex;
          return (
            <button
              key={banner.id}
              type="button"
              aria-label={t.promoBannerGoToSlide.replace(
                "{n}",
                String(index + 1),
              )}
              aria-current={selected ? "true" : undefined}
              onClick={() => {
                unlockIndexes(index, (index + 1) % banners.length);
                emblaApi?.scrollTo(index);
                bumpInteraction();
              }}
              className={`h-2.5 w-2.5 rounded-full transition ${
                selected ? "bg-white" : "bg-white/40 hover:bg-white/70"
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}
