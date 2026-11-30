"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

import { useCart } from "@/context/CartContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  browserCheckoutIdempotencyStorage,
  clearMatchingCheckoutIdempotencyAttempt,
} from "@/lib/orders/checkout-idempotency-key";
import { formatOrderNumber } from "@/lib/orders/format-order-number";
import type { CheckoutPaymentView } from "@/lib/orders/read-checkout-payment-status";

type Props = {
  payment: CheckoutPaymentView;
};

export default function CheckoutPaymentStatusContent({ payment }: Props) {
  const { t } = useLanguage();
  const router = useRouter();
  const { removePurchasedQuantities } = useCart();
  const cartClearedRef = useRef(false);

  useEffect(() => {
    if (payment.state !== "paid") {
      return;
    }

    if (payment.idempotencyKey) {
      clearMatchingCheckoutIdempotencyAttempt(
        browserCheckoutIdempotencyStorage(),
        payment.idempotencyKey,
      );
    }

    if (!payment.checkoutId || payment.purchasedLines.length === 0 || cartClearedRef.current) {
      return;
    }

    const key = `blades.checkout.fulfilled.${payment.checkoutId}`;

    try {
      if (localStorage.getItem(key)) {
        cartClearedRef.current = true;
        return;
      }
      // Mark before mutating cart so reload/back cannot subtract again.
      localStorage.setItem(key, "1");
      cartClearedRef.current = true;
      removePurchasedQuantities(payment.purchasedLines);
    } catch {
      if (!cartClearedRef.current) {
        cartClearedRef.current = true;
        removePurchasedQuantities(payment.purchasedLines);
      }
    }
  }, [payment, removePurchasedQuantities]);

  if (payment.state === "unavailable") {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold">{t.orderNotFound}</h1>
        <p className="mt-3 text-zinc-500 dark:text-zinc-400">
          {t.orderNotFoundDescription}
        </p>
        <Link
          href="/"
          className="mt-8 inline-block rounded-xl bg-black px-5 py-3 font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-black"
        >
          {t.continueShopping}
        </Link>
      </div>
    );
  }

  const hasOrderNumber = Boolean(payment.orderNumber);
  const orderNumber = formatOrderNumber(payment.orderNumber);
  const copy = {
    paid: {
      title: t.paymentReturnPaidTitle,
      body: hasOrderNumber
        ? t.paymentReturnPaidBody.replace("{orderNumber}", orderNumber)
        : t.paymentReturnPaidBodyNoOrder,
    },
    pending: {
      title: t.paymentReturnPendingTitle,
      body: hasOrderNumber
        ? t.paymentReturnPendingBody.replace("{orderNumber}", orderNumber)
        : t.paymentReturnUncertainBody,
    },
    failed: {
      title: t.paymentReturnFailedTitle,
      body: hasOrderNumber
        ? t.paymentReturnFailedBody.replace("{orderNumber}", orderNumber)
        : t.paymentReturnFailedBodyNoOrder,
    },
    refund_pending: {
      title: t.paymentReturnRefundPendingTitle,
      body: hasOrderNumber
        ? t.paymentReturnRefundPendingBody.replace("{orderNumber}", orderNumber)
        : t.paymentReturnRefundPendingBodyNoOrder,
    },
    refunded: {
      title: t.paymentReturnRefundedTitle,
      body: hasOrderNumber
        ? t.paymentReturnRefundedBody.replace("{orderNumber}", orderNumber)
        : t.paymentReturnRefundedBodyNoOrder,
    },
  }[payment.state];

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 text-center">
      {hasOrderNumber ? (
        <p
          className={
            payment.state === "paid"
              ? "text-sm font-medium text-green-600"
              : "text-sm font-medium text-zinc-500 dark:text-zinc-400"
          }
        >
          {t.orderNumberLabel}: {orderNumber}
        </p>
      ) : null}
      <h1 className={`${hasOrderNumber ? "mt-2" : ""} text-4xl font-bold`}>
        {copy.title}
      </h1>
      <p className="mt-3 text-zinc-500 dark:text-zinc-400">{copy.body}</p>
      <div className="mt-8 flex flex-col items-center gap-3">
        {payment.state === "paid" && payment.orderId ? (
          <Link
            href={`/checkout/success/${payment.orderId}`}
            className="inline-block rounded-xl bg-black px-5 py-3 font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-black"
          >
            {t.paymentReturnViewOrder}
          </Link>
        ) : null}
        {payment.state === "failed" ? (
          <Link
            href="/checkout"
            className="inline-block rounded-xl bg-black px-5 py-3 font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-black"
          >
            {t.paymentReturnRetryCta}
          </Link>
        ) : null}
        {payment.state !== "paid" && payment.state !== "failed" ? (
          <button
            type="button"
            onClick={() => router.refresh()}
            className="inline-block rounded-xl bg-black px-5 py-3 font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-black"
          >
            {t.paymentReturnCheckAgain}
          </button>
        ) : null}
        <Link
          href="/"
          className="inline-block rounded-xl border border-zinc-300 px-5 py-3 font-semibold transition hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          {t.continueShopping}
        </Link>
      </div>
    </div>
  );
}
