"use client";

import Link from "next/link";
import { ProductPrice } from "@/components/product/ProductPrice";
import { useCart } from "@/context/CartContext";
import { useLanguage } from "@/context/LanguageContext";
import type { QuoteCheckoutLine } from "@/lib/orders/quote-checkout";
import type { ProductPricing } from "@/lib/products/pricing";
import type { FulfillmentMethod } from "@/lib/orders/validate-order";
import PlaceOrderButton from "../form/PlaceOrderButton";

type Props = {
  resuming: boolean;
  isFormValid: boolean;
  isSubmitting: boolean;
  submissionError: string | null;
  createdOrderId: string | null;
  quoteReady: boolean;
  quoteLoading: boolean;
  quoteLines: readonly QuoteCheckoutLine[] | null;
  quoteSubtotal: string | null;
  quoteError: string | null;
  priceChanged: boolean;
  fulfillmentMethod: FulfillmentMethod;
  acceptedTerms: boolean;
  onAcceptedTermsChange: (accepted: boolean) => void;
  onPlaceOrder: () => void;
};

function quoteLinePricing(line: QuoteCheckoutLine): ProductPricing {
  return {
    price: Number(line.regularPrice),
    sale_price:
      line.regularPrice === line.unitPrice ? null : Number(line.unitPrice),
  };
}

export default function OrderSummary({
  resuming,
  isFormValid,
  isSubmitting,
  submissionError,
  createdOrderId,
  quoteReady,
  quoteLoading,
  quoteLines,
  quoteSubtotal,
  quoteError,
  priceChanged,
  fulfillmentMethod,
  acceptedTerms,
  onAcceptedTermsChange,
  onPlaceOrder,
}: Props) {
  const { t } = useLanguage();
  const {
    selectedItems,
    selectedCartCount,
  } = useCart();
  const hasSelection = selectedItems.length > 0;
  const quotedLines = new Map(
    (quoteLines ?? []).map((line) => [
      line.productId.trim().toLowerCase(),
      line,
    ]),
  );
  const isPlaceOrderDisabled =
    !isFormValid ||
    !hasSelection ||
    isSubmitting ||
    Boolean(createdOrderId) ||
    (!resuming && (!quoteReady || quoteLoading || Boolean(quoteError)));

  let statusMessage = t.checkoutFormIncomplete;
  let statusClassName = "text-zinc-500 dark:text-zinc-400";

  if (createdOrderId) {
    statusMessage = t.orderCreatedSuccess.replace(
      "{orderId}",
      createdOrderId,
    );
    statusClassName = "text-green-600";
  } else if (submissionError) {
    statusMessage = submissionError;
    statusClassName = "text-red-600";
  } else if (resuming) {
    statusMessage = t.checkoutResumeHint;
  } else if (quoteError) {
    statusMessage = quoteError;
    statusClassName = "text-red-600";
  } else if (!hasSelection) {
    statusMessage = t.noCartItemsSelected;
    statusClassName = "text-red-600";
  } else if (isSubmitting) {
    statusMessage = t.orderSubmitting;
    statusClassName = "text-zinc-500 dark:text-zinc-400";
  } else if (priceChanged) {
    statusMessage = t.checkoutQuotePriceChanged;
    statusClassName = "text-red-600";
  } else if (quoteLoading || !quoteReady) {
    statusMessage = t.checkoutQuoteLoading;
    statusClassName = "text-zinc-500 dark:text-zinc-400";
  } else if (isFormValid) {
    statusMessage = t.checkoutFormReady;
    statusClassName = "text-green-600";
  }

  return (
    <aside className="sticky top-24 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">

      <div className="mb-6">

        <h2 className="text-2xl font-bold">
          {t.orderSummary}
        </h2>

        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          {t.orderSummaryDescription}
        </p>

      </div>

      <div className="mb-6 space-y-4">
        {!hasSelection ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {t.noCartItemsSelected}
          </p>
        ) : (
          selectedItems.map((item) => {
            const quoteLine = quotedLines.get(item.id.trim().toLowerCase());

            return (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {item.title}
                  </p>
                  <p className="mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-zinc-500 dark:text-zinc-400">
                    {quoteLine ? (
                      <ProductPrice
                        product={quoteLinePricing(quoteLine)}
                        size="compact"
                        showPercent={false}
                      />
                    ) : null}
                    <span>
                      × {quoteLine ? quoteLine.quantity : item.quantity}
                    </span>
                  </p>
                </div>

                {quoteLine ? (
                  <span className="shrink-0 text-base font-semibold tabular-nums">
                    ₾{quoteLine.lineTotal}
                  </span>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      <div className="my-6 border-t border-zinc-200 dark:border-zinc-800" />

      <div className="space-y-4">

        <div className="flex items-center justify-between">

          <span className="text-zinc-600 dark:text-zinc-400">
            {t.selectedCartItemsLabel}
          </span>

          <span className="font-medium">
            {selectedCartCount}
          </span>

        </div>

        <div className="flex items-center justify-between">

          <span className="text-zinc-600 dark:text-zinc-400">
            {t.subtotal}
          </span>

          <span className="font-medium">
            {quoteSubtotal === null ? "—" : `₾${quoteSubtotal}`}
          </span>

        </div>

        <div className="flex items-center justify-between">

          <span className="text-zinc-600 dark:text-zinc-400">
            {fulfillmentMethod === "pickup"
              ? t.summaryReceiptMethod
              : t.shipping}
          </span>

          <span
            className={
              fulfillmentMethod === "pickup"
                ? "font-medium"
                : "font-medium text-green-600"
            }
          >
            {fulfillmentMethod === "pickup"
              ? t.fulfillmentPickup
              : t.shippingFree}
          </span>

        </div>

      </div>

      <div className="my-6 border-t border-zinc-200 dark:border-zinc-800" />

      <div className="flex items-center justify-between text-lg font-bold">

        <span>{t.total}</span>

        <span>{quoteSubtotal === null ? "—" : `₾${quoteSubtotal}`}</span>

      </div>

      <p className={`mt-6 text-sm ${statusClassName}`}>
        {statusMessage}
      </p>

      <div className="mt-4 flex items-start gap-3">
        <input
          id="checkout-consent"
          name="acceptedTerms"
          type="checkbox"
          checked={acceptedTerms}
          onChange={(event) => onAcceptedTermsChange(event.target.checked)}
          disabled={isSubmitting}
          className="mt-1 h-4 w-4 shrink-0 accent-black dark:accent-white"
        />
        <label
          htmlFor="checkout-consent"
          className="text-sm leading-6 text-zinc-600 dark:text-zinc-300"
        >
          {t.accountConsentBeforeTerms}{" "}
          <Link
            href="/terms"
            className="font-semibold text-zinc-900 underline underline-offset-2 dark:text-white"
          >
            {t.accountConsentTermsLink}
          </Link>{" "}
          {t.accountConsentBetween}{" "}
          <Link
            href="/privacy"
            className="font-semibold text-zinc-900 underline underline-offset-2 dark:text-white"
          >
            {t.accountConsentPrivacyLink}
          </Link>
          {t.accountConsentAfter}
        </label>
      </div>

      <div className="mt-4">
        <PlaceOrderButton
          resuming={resuming}
          disabled={isPlaceOrderDisabled}
          isSubmitting={isSubmitting}
          onClick={onPlaceOrder}
        />
      </div>

      <nav
        aria-label={t.checkoutLegalNav}
        className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400"
      >
        <Link
          href="/delivery"
          className="inline-flex min-h-11 items-center underline-offset-2 transition hover:text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 dark:hover:text-white"
        >
          {t.navDelivery}
        </Link>
        <Link
          href="/returns"
          className="inline-flex min-h-11 items-center underline-offset-2 transition hover:text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 dark:hover:text-white"
        >
          {t.navReturns}
        </Link>
        <Link
          href="/terms"
          className="inline-flex min-h-11 items-center underline-offset-2 transition hover:text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/50 dark:hover:text-white"
        >
          {t.navTerms}
        </Link>
      </nav>

      <Link
        href="/cart"
        className="mt-1 block text-center text-sm text-zinc-500 transition hover:text-black dark:hover:text-white"
      >
        {t.backToCart}
      </Link>

    </aside>
  );
}
