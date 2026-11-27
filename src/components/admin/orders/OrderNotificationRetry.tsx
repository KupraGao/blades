"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { retryOrderNotification } from "@/actions/orders/retry-order-notification";
import { useLanguage } from "@/context/LanguageContext";

type Problem = {
  eventType: "order_received" | "payment_confirmed" | "admin_paid_order_notification" | "contract_confirmed";
  status: "failed" | "exhausted";
  attemptCount: number;
};

type Props = {
  orderId: string;
  problems: readonly Problem[];
};

export default function OrderNotificationRetry({ orderId, problems }: Props) {
  const { t } = useLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  if (problems.length === 0) return null;

  const label = {
    order_received: t.adminNoticeOrderReceived,
    payment_confirmed: t.adminNoticePaymentConfirmed,
    admin_paid_order_notification: t.adminNoticeOwnerPaid,
    contract_confirmed: t.adminNoticeContractConfirmed,
  };

  function retry(eventType: Problem["eventType"]) {
    setError(false);
    startTransition(async () => {
      const result = await retryOrderNotification(orderId, eventType);
      if (!result.success) {
        setError(true);
        return;
      }
      router.refresh();
    });
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-white">{t.adminNoticeTitle}</h2>
      <div className="mt-4 flex flex-col gap-3">
        {problems.map((problem) => (
          <div key={problem.eventType} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-zinc-300">
              {label[problem.eventType]}
              {" · "}
              {problem.status === "exhausted" ? t.adminNoticeExhausted : t.adminNoticeFailed}
              {` · ${problem.attemptCount}`}
            </p>
            <button
              type="button"
              onClick={() => retry(problem.eventType)}
              disabled={pending}
              className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-60"
            >
              {t.adminNoticeRetry}
            </button>
          </div>
        ))}
      </div>
      {error ? <p className="mt-3 text-sm text-red-400">{t.adminNoticeFailed}</p> : null}
    </section>
  );
}
