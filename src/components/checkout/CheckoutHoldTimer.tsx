"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useLanguage } from "@/context/LanguageContext";
import {
  formatHoldCountdown,
  remainingHoldMs,
  type CheckoutHoldUiPhase,
} from "@/lib/orders/checkout-selection-hold";

type Props = {
  phase: CheckoutHoldUiPhase;
  expiresAt: string | null;
  onExpired: () => void;
  onExpiredBackToCart: () => void;
};

export default function CheckoutHoldTimer({
  phase,
  expiresAt,
  onExpired,
  onExpiredBackToCart,
}: Props) {
  const { t } = useLanguage();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (phase !== "active" || !expiresAt) {
      return;
    }

    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, expiresAt]);

  const remainingMs =
    phase === "active" && expiresAt ? remainingHoldMs(expiresAt, nowMs) : 0;

  useEffect(() => {
    if (phase !== "active" || !expiresAt) return;
    if (remainingHoldMs(expiresAt, nowMs) > 0) return;
    onExpired();
  }, [phase, expiresAt, nowMs, onExpired]);

  if (phase === "pending") {
    return null;
  }

  if (phase === "bank_active") {
    return (
      <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        <p className="font-medium">{t.checkoutHoldBankActiveTitle}</p>
        <p className="mt-1">{t.checkoutHoldBankActiveBody}</p>
      </div>
    );
  }

  if (phase === "expired_released") {
    return (
      <div className="mb-6 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
        <p className="font-medium">{t.checkoutHoldExpiredTitle}</p>
        <p className="mt-1">{t.checkoutHoldExpiredBody}</p>
        <Link
          href="/cart"
          onClick={onExpiredBackToCart}
          className="mt-3 inline-flex rounded-lg border border-red-300 px-3 py-1.5 text-sm font-semibold transition hover:bg-red-100 dark:border-red-700 dark:hover:bg-red-900/40"
        >
          {t.checkoutHoldBackToCart}
        </Link>
      </div>
    );
  }

  if (!expiresAt || remainingMs <= 0) {
    return null;
  }

  const urgent = remainingMs <= 60_000;

  return (
    <div
      className={
        urgent
          ? "mb-6 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
          : "mb-6 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
      }
      aria-live="polite"
    >
      {t.checkoutHoldTimerLabel.replace(
        "{time}",
        formatHoldCountdown(remainingMs),
      )}
    </div>
  );
}
