"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { confirmOrderContract } from "@/actions/orders/confirm-order-contract";
import { useLanguage } from "@/context/LanguageContext";
import { formatAdminDateTime } from "@/lib/i18n/format-admin-date";

type Props = {
  orderId: string;
  paymentStatus: string | null;
  status: string;
  contractConfirmedAt: unknown;
};

export default function ContractAcceptanceAction({
  orderId,
  paymentStatus,
  status,
  contractConfirmedAt,
}: Props) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const confirmedAt = typeof contractConfirmedAt === "string" && contractConfirmedAt.trim()
    ? contractConfirmedAt
    : null;
  const columnPresent = contractConfirmedAt !== undefined;

  if (!columnPresent) return null;
  if (paymentStatus !== "paid" || status === "cancelled") return null;

  function accept() {
    setError(null);
    startTransition(async () => {
      const result = await confirmOrderContract(orderId);
      if (!result.success) {
        setError(result.error === "unavailable" ? t.adminContractUnavailable : t.adminContractAwaiting);
        return;
      }
      router.refresh();
    });
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-white">
        {confirmedAt ? t.adminContractAccepted : t.adminContractAwaiting}
      </h2>
      {confirmedAt ? (
        <p className="mt-2 text-sm text-zinc-300">
          {t.adminContractAcceptedAt}: {formatAdminDateTime(confirmedAt, language)}
        </p>
      ) : (
        <button
          type="button"
          onClick={accept}
          disabled={pending}
          className="mt-4 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-60"
        >
          {t.adminAcceptContract}
        </button>
      )}
      {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
    </section>
  );
}
