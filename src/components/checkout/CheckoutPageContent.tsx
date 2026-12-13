"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createOrder } from "@/actions/orders/create-order";
import {
  ensureCheckoutHoldAction,
  releaseCheckoutHoldAction,
} from "@/actions/orders/checkout-selection-hold";
import { getCheckoutSessionAction } from "@/actions/orders/get-checkout-session";
import {
  quoteCheckoutOrder,
  type QuoteCheckoutActionErrorCode,
  type QuoteCheckoutActionResult,
} from "@/actions/orders/quote-checkout";
import { useCart } from "@/context/CartContext";
import { useLanguage } from "@/context/LanguageContext";
import { localizeStorefrontMessage } from "@/lib/i18n/localize-storefront-message";
import { resolveCheckoutPaymentNavigation } from "@/lib/orders/checkout-payment-navigation";
import {
  browserCheckoutIdempotencyStorage,
  canonicalCheckoutIdempotencyIdentity,
  clearMatchingCheckoutIdempotencyAttempt,
  clearReleasedCheckoutClientState,
  continuationIdentity,
  hasSubmittedDeliverySelection,
  readStoredCheckoutAttempt,
  resolveCheckoutHoldKey,
  resolveCheckoutIdempotencyKey,
} from "@/lib/orders/checkout-idempotency-key";
import {
  browserCartCheckoutNoticeStorage,
  writeCartCheckoutNotice,
} from "@/lib/orders/cart-checkout-notice";
import {
  holdUiFromEnsureResult,
  shouldRestartHoldAfterRelease,
  type CheckoutHoldUiPhase,
} from "@/lib/orders/checkout-selection-hold";
import CheckoutHoldTimer from "./CheckoutHoldTimer";
import {
  isCurrentQuoteResponse,
  quotePricesMatch,
  quoteSelectionKey,
  type QuotePriceSnapshot,
} from "@/lib/orders/quote-checkout-display";
import type { QuoteCheckoutLine } from "@/lib/orders/quote-checkout";
import {
  DEFAULT_PAYMENT_METHOD,
  isValidFulfillmentPaymentCombination,
} from "@/lib/orders/payment-rules";
import type {
  CreateOrderInput,
  FulfillmentMethod,
} from "@/lib/orders/validate-order";
import CustomerInformationForm from "./form/CustomerInformationForm";
import OrderSummary from "./summary/OrderSummary";
import {
  CheckoutCustomerFormField,
  CheckoutCustomerFormTouched,
  CheckoutCustomerFormValues,
  initialCheckoutCustomerFormValues,
} from "./form/types";
import { getCustomerFormErrors } from "./form/validate-customer-form";

const CART_STORAGE_KEY = "cart";
const CART_CHANGE_EVENT = "blades-cart-change";

type QuoteSelection = {
  productId: string;
  quantity: number;
};

type CheckoutQuoteRecord =
  | {
      status: "ready";
      selectionKey: string;
      refreshId: number;
      lines: QuoteCheckoutLine[];
      subtotal: string;
      deliveryAllowed: boolean;
    }
  | {
      status: "error";
      selectionKey: string;
      refreshId: number;
      code: QuoteCheckoutActionErrorCode;
      title: string | null;
    };

type PriceChangeNotice = {
  selectionKey: string;
  refreshId: number;
};

function selectionLinesFrom(
  items: readonly { id: string; quantity: number }[],
): QuoteSelection[] {
  return items.map((item) => ({
    productId: item.id,
    quantity: item.quantity,
  }));
}

function priceSnapshot(
  subtotal: string,
  lines: readonly QuoteCheckoutLine[],
): QuotePriceSnapshot {
  return {
    subtotal,
    lines: lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    })),
  };
}

function quoteErrorText(
  code: QuoteCheckoutActionErrorCode,
  title: string | null,
  t: {
    orderErrorProductsNotFound: string;
    orderErrorInsufficientStock: string;
    orderErrorInvalidStock: string;
    orderErrorInvalidPrice: string;
    orderErrorProductTitleRequired: string;
    orderErrorQuantityInvalid: string;
    orderErrorCartEmpty: string;
    orderErrorGeneric: string;
  },
): string {
  const product = title?.trim() || "unknown";

  switch (code) {
    case "missing_product":
    case "invalid_product_id":
      return t.orderErrorProductsNotFound;
    case "insufficient_stock":
      return t.orderErrorInsufficientStock.replace("{product}", product);
    case "unavailable_stock":
      return t.orderErrorInvalidStock.replace("{product}", product);
    case "invalid_price":
      return t.orderErrorInvalidPrice.replace("{product}", product);
    case "empty_title":
      return t.orderErrorProductTitleRequired;
    case "invalid_quantity":
      return t.orderErrorQuantityInvalid;
    case "empty_cart":
      return t.orderErrorCartEmpty;
    case "checkout_forbidden":
    case "quote_unavailable":
      return t.orderErrorGeneric;
    default:
      return t.orderErrorGeneric;
  }
}

type CheckoutContactDetails = Pick<CheckoutCustomerFormValues, "fullName" | "phone" | "email" | "address">;
type CheckoutSimulationChoice = "http400" | "rejected" | "completed";

export default function CheckoutPageContent({
  initialContact,
  paymentSimulation = false,
}: {
  initialContact?: CheckoutContactDetails;
  paymentSimulation?: boolean;
}) {
  const router = useRouter();
  const { t } = useLanguage();
  const { selectedItems, removeItemsByIds, removePurchasedQuantities } = useCart();

  const [values, setValues] = useState<CheckoutCustomerFormValues>(
    () => ({ ...initialCheckoutCustomerFormValues, ...initialContact }),
  );
  const [contactEdited, setContactEdited] = useState({
    fullName: false,
    phone: false,
    email: false,
    address: false,
    fulfillment: false,
    payment: false,
  });
  const editedRef = useRef(contactEdited);
  const [touched, setTouched] = useState<CheckoutCustomerFormTouched>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [simulationChoice, setSimulationChoice] = useState<CheckoutSimulationChoice>("http400");
  const [submissionError, setSubmissionError] = useState<string | null>(
    null,
  );
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(
    null,
  );
  const [quoteRefreshId, setQuoteRefreshId] = useState(0);
  const [submittedAttempt, setSubmittedAttempt] = useState(() =>
    readStoredCheckoutAttempt(browserCheckoutIdempotencyStorage()),
  );
  const [missingAttemptKey, setMissingAttemptKey] = useState<string | null>(null);
  const [priceChangeNotice, setPriceChangeNotice] =
    useState<PriceChangeNotice | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);
  const [holdPhase, setHoldPhase] = useState<CheckoutHoldUiPhase>("pending");
  const [holdError, setHoldError] = useState<string | null>(null);
  const holdKeyRef = useRef<string | null>(null);
  const bankStartedRef = useRef(false);
  const holdExpiredHandledRef = useRef(false);
  // Blocks ensure from minting a replacement hold while TTL expiry is finishing.
  const holdExpiryLockRef = useRef(false);
  // Leave-navigation release must finish before the route changes; overlapping
  // soft-nav can abort the Server Action and orphan prepared reserved_quantity.
  const leaveReleaseInFlightRef = useRef(false);

  const selectionLines = selectionLinesFrom(selectedItems);
  const identity = {
    customerName: values.fullName,
    customerPhone: values.phone,
    customerEmail: values.email,
    customerAddress: values.fulfillmentMethod === "pickup" ? "" : values.address,
    fulfillmentMethod: values.fulfillmentMethod,
    paymentMethod: values.paymentMethod,
    items: selectionLines,
  };
  const savedOnlineAttempt = submittedAttempt;
  // Unedited system values must keep the stored payment identity.
  const continuation = savedOnlineAttempt
    ? continuationIdentity({
        form: identity,
        storedIdentity: savedOnlineAttempt.identity,
        prefill: initialContact,
        defaults: {
          fulfillmentMethod: initialCheckoutCustomerFormValues.fulfillmentMethod,
          paymentMethod: initialCheckoutCustomerFormValues.paymentMethod,
        },
        edited: contactEdited,
      })
    : null;
  const matchingAttempt = continuation ? savedOnlineAttempt : null;
  const selectionKey = quoteSelectionKey(selectionLines);
  const [activeKey, setActiveKey] = useState(selectionKey);
  const [activeLines, setActiveLines] = useState(selectionLines);
  const [quoteRecord, setQuoteRecord] = useState<CheckoutQuoteRecord | null>(
    null,
  );
  // Starts unset so delivery is not accepted before the first verified quote.
  const [appliedDeliveryAllowed, setAppliedDeliveryAllowed] = useState<
    boolean | null
  >(null);

  if (activeKey !== selectionKey) {
    setActiveKey(selectionKey);
    setActiveLines(selectionLines);
  }

  const generationRef = useRef(0);
  const selectionKeyRef = useRef(selectionKey);
  const submitLockRef = useRef(false);

  const storeQuote = useCallback(
    (
      result: QuoteCheckoutActionResult,
      key: string,
      refreshId: number,
    ) => {
      if (!result.ok) {
        setQuoteRecord({
          status: "error",
          selectionKey: key,
          refreshId,
          code: result.error.code,
          title: result.error.title,
        });
        return;
      }

      setQuoteRecord({
        status: "ready",
        selectionKey: key,
        refreshId,
        lines: result.lines,
        subtotal: result.subtotal,
        deliveryAllowed: result.deliveryAllowed,
      });
    },
    [],
  );

  useEffect(() => {
    const attempt = readStoredCheckoutAttempt(browserCheckoutIdempotencyStorage());
    if (!attempt || editedRef.current.fulfillment || editedRef.current.payment) return;
    setSubmittedAttempt((current) => current ?? attempt);
    setValues((current) => {
      const restored = continuationIdentity({
        form: {
          customerName: current.fullName,
          customerPhone: current.phone,
          customerEmail: current.email,
          customerAddress: current.fulfillmentMethod === "pickup" ? "" : current.address,
          fulfillmentMethod: current.fulfillmentMethod,
          paymentMethod: current.paymentMethod,
          items: selectionLines,
        },
        storedIdentity: attempt.identity,
        prefill: initialContact,
        defaults: {
          fulfillmentMethod: initialCheckoutCustomerFormValues.fulfillmentMethod,
          paymentMethod: initialCheckoutCustomerFormValues.paymentMethod,
        },
        edited: editedRef.current,
      });
      const fulfillment = restored?.fulfillmentMethod === "delivery" ||
        restored?.fulfillmentMethod === "pickup"
        ? restored.fulfillmentMethod
        : null;
      const payment = restored?.paymentMethod === "online" ||
        restored?.paymentMethod === "pay_at_pickup"
        ? restored.paymentMethod
        : null;
      if (!restored || !fulfillment || !payment) {
        return current.paymentMethod === "pay_at_pickup"
          ? { ...current, paymentMethod: "online" }
          : current;
      }
      const address = fulfillment === "pickup" ? "" : restored.customerAddress;
      if (
        current.fulfillmentMethod === fulfillment &&
        current.paymentMethod === payment &&
        (fulfillment === "pickup" || current.address === address || editedRef.current.address)
      ) {
        return current;
      }
      return {
        ...current,
        fulfillmentMethod: fulfillment,
        paymentMethod: payment,
        address: editedRef.current.address ? current.address : address,
      };
    });
  }, [initialContact, selectionKey]);

  useEffect(() => {
    const invalidate = () => {
      generationRef.current += 1;
      setQuoteRefreshId((current) => current + 1);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== CART_STORAGE_KEY) {
        return;
      }

      invalidate();
    };

    window.addEventListener(CART_CHANGE_EVENT, invalidate);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(CART_CHANGE_EVENT, invalidate);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || submitLockRef.current) {
        return;
      }

      generationRef.current += 1;
      setQuoteRefreshId((current) => current + 1);
    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const [holdSelectionKey, setHoldSelectionKey] = useState(selectionKey);
  if (holdSelectionKey !== selectionKey) {
    setHoldSelectionKey(selectionKey);
    setHoldPhase("pending");
    setHoldError(null);
    setHoldExpiresAt(null);
  }

  useEffect(() => {
    holdExpiredHandledRef.current = false;
  }, [selectionKey]);

  useEffect(() => {
    if (selectedItems.length === 0) {
      return;
    }
    // Uncertain/active bank attempt: never mint a second hold for this key.
    if (holdPhase === "bank_active") {
      return;
    }
    // Confirmed TTL release stays on this screen until the shopper leaves.
    if (holdPhase === "expired_released" || holdExpiryLockRef.current) {
      return;
    }
    // Leave-navigation is releasing (or just released) this prepared hold.
    // Reminting here orphans reserved_quantity after a successful release.
    if (leaveReleaseInFlightRef.current) {
      return;
    }

    const storage = browserCheckoutIdempotencyStorage();
    const holdKey = resolveCheckoutHoldKey(storage, selectionKey);
    holdKeyRef.current = holdKey;
    const lines = selectionLinesFrom(selectedItems);
    let active = true;

    void (async () => {
      // Stale client identity: sync from server before minting a conflicting hold.
      const session = await getCheckoutSessionAction(holdKey);
      if (!active || holdExpiryLockRef.current) return;
      // unauthorized: same key + ensure re-issues guest proof; never mint a
      // second identity (that would double-reserve the same cart).
      if (session.phase === "completed") {
        clearReleasedCheckoutClientState(storage, holdKey);
        const freshKey = resolveCheckoutHoldKey(storage, selectionKey);
        holdKeyRef.current = freshKey;
      }

      const key = holdKeyRef.current ?? holdKey;
      const result = await ensureCheckoutHoldAction(key, lines);
      if (!active || holdExpiryLockRef.current) return;
      if (!result.ok) {
        setHoldError(
          result.messageCode in t
            ? t[result.messageCode as keyof typeof t]
            : t.orderErrorGeneric,
        );
        if (result.messageCode === "orderErrorCheckoutHoldExpired") {
          clearReleasedCheckoutClientState(storage, key);
          holdKeyRef.current = null;
          setHoldExpiresAt(null);
          setHoldPhase("expired_released");
        }
        return;
      }
      setHoldError(null);
      if (result.hold.result === "already_paid") {
        // Paid checkout identity must not block a new independent purchase.
        clearReleasedCheckoutClientState(storage, key);
        holdKeyRef.current = null;
        setHoldExpiresAt(null);
        setHoldPhase("pending");
        setQuoteRefreshId((current) => current + 1);
        return;
      }
      const ui = holdUiFromEnsureResult(result.hold);
      if (ui.phase === "bank_active") {
        // Keep the checkout key. Clearing it would allow a second hold.
        bankStartedRef.current = true;
        setHoldExpiresAt(null);
        setHoldPhase("bank_active");
        return;
      }
      bankStartedRef.current = false;
      setHoldExpiresAt(ui.expiresAt);
      setHoldPhase("active");
      holdExpiredHandledRef.current = false;
    })().catch(() => {
      if (!active) return;
      setHoldError(t.orderErrorGeneric);
      setHoldPhase("pending");
    });

    return () => {
      active = false;
    };
  }, [selectionKey, selectedItems, holdPhase, t, quoteRefreshId]);

  useEffect(() => {
    const clearClientHoldIfReleased = (
      key: string,
      result: "released" | "absent" | "bank_active" | "completed" | "forbidden",
    ) => {
      if (!shouldRestartHoldAfterRelease(result)) {
        return;
      }
      // Only clear when this key is still the active Checkout Identity.
      // A delayed release must not wipe a newer independent purchase key.
      if (holdKeyRef.current !== null && holdKeyRef.current !== key) {
        return;
      }
      clearReleasedCheckoutClientState(
        browserCheckoutIdempotencyStorage(),
        key,
      );
      holdKeyRef.current = null;
      setHoldExpiresAt(null);
    };

    const releasePreparedHoldForLeave = async (key: string) => {
      const result = await releaseCheckoutHoldAction(key);
      clearClientHoldIfReleased(key, result.result);
      return result.result;
    };

    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === "/checkout" || url.pathname.startsWith("/checkout/")) {
        return;
      }
      const key = holdKeyRef.current;
      // Payment Lifecycle owns bank-touched holds — do not block or release here.
      if (!key || bankStartedRef.current || submitLockRef.current) return;
      if (leaveReleaseInFlightRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      // Await release before leaving. Fire-and-forget soft-nav aborts the
      // Server Action and leaves reserved_quantity stuck until TTL/opportunistic cleanup.
      event.preventDefault();
      event.stopPropagation();
      leaveReleaseInFlightRef.current = true;
      // Blocks ensure remint without showing the TTL-expiry banner.
      holdExpiryLockRef.current = true;
      setHoldExpiresAt(null);
      const nextHref = `${url.pathname}${url.search}${url.hash}`;
      void (async () => {
        try {
          await releasePreparedHoldForLeave(key);
        } finally {
          // Keep leave lock until hard nav unmounts — do not remint on the way out.
          window.location.assign(nextHref);
        }
      })();
    };

    const onPopState = () => {
      const key = holdKeyRef.current;
      // Payment Lifecycle owns bank-touched holds — do not block or release here.
      if (!key || bankStartedRef.current || submitLockRef.current) return;
      if (leaveReleaseInFlightRef.current) return;
      leaveReleaseInFlightRef.current = true;
      holdExpiryLockRef.current = true;
      setHoldExpiresAt(null);
      // History has already moved. Capture the destination, then reclaim
      // /checkout so this tree stays mounted long enough for the Server Action.
      // (popstate cannot preventDefault; unmount aborts release like soft-nav leave.)
      const destination =
        `${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.history.pushState(null, "", "/checkout");
      void (async () => {
        try {
          await releasePreparedHoldForLeave(key);
        } finally {
          const safeDestination =
            destination === "/checkout" || destination.startsWith("/checkout/")
              ? "/cart"
              : destination;
          window.location.assign(safeDestination);
        }
      })();
    };

    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  const returnToCartAfterHoldExpiry = useCallback((releasedKey?: string | null) => {
    holdExpiryLockRef.current = true;
    const key = releasedKey ?? holdKeyRef.current;
    holdKeyRef.current = null;
    setHoldExpiresAt(null);
    setHoldPhase("expired_released");
    writeCartCheckoutNotice(
      browserCartCheckoutNoticeStorage(),
      "checkout_hold_expired",
    );
    // Release again after locking ensure, then hard-navigate. Soft replace keeps
    // the shop layout mounted so an open CartDrawer can restore focus onto its
    // /checkout link and bounce back with a new 5-minute hold.
    void (async () => {
      if (key) {
        await releaseCheckoutHoldAction(key);
      }
      clearReleasedCheckoutClientState(
        browserCheckoutIdempotencyStorage(),
        key,
      );
      window.location.assign("/cart");
    })();
  }, []);

  const returnToCartAfterPaymentRedirectFailure = useCallback(
    async (idempotencyKey: string | null) => {
      const storage = browserCheckoutIdempotencyStorage();
      const key = idempotencyKey ?? holdKeyRef.current;
      if (key) {
        // Safe for prepared holds; bank_active release returns bank_active.
        const release = await releaseCheckoutHoldAction(key);
        if (shouldRestartHoldAfterRelease(release.result)) {
          clearReleasedCheckoutClientState(storage, key);
        } else {
          // Keep identity for bank_active so payment status can resume.
          writeCartCheckoutNotice(
            browserCartCheckoutNoticeStorage(),
            "payment_redirect_unavailable",
          );
          router.replace("/cart");
          return;
        }
      } else {
        clearReleasedCheckoutClientState(storage, null);
      }
      holdKeyRef.current = null;
      bankStartedRef.current = false;
      setHoldExpiresAt(null);
      writeCartCheckoutNotice(
        browserCartCheckoutNoticeStorage(),
        "payment_redirect_unavailable",
      );
      router.replace("/cart");
    },
    [router],
  );

  const handleHoldExpired = useCallback(() => {
    if (
      holdExpiredHandledRef.current
      || bankStartedRef.current
      || holdExpiryLockRef.current
    ) {
      return;
    }
    holdExpiredHandledRef.current = true;
    holdExpiryLockRef.current = true;
    // Flip phase immediately so the ensure effect cleans up in-flight work
    // before release/remount races can mint a replacement hold.
    setHoldExpiresAt(null);
    setHoldPhase("expired_released");
    const key = holdKeyRef.current;
    if (!key) {
      returnToCartAfterHoldExpiry(null);
      return;
    }
    void releaseCheckoutHoldAction(key).then((result) => {
      if (shouldRestartHoldAfterRelease(result.result)) {
        returnToCartAfterHoldExpiry(key);
        return;
      }
      if (result.result === "bank_active" || result.result === "completed") {
        // Do not clear client keys — a new key would mint a duplicate reserve.
        holdExpiryLockRef.current = false;
        bankStartedRef.current = true;
        setHoldExpiresAt(null);
        setHoldPhase("bank_active");
        holdExpiredHandledRef.current = false;
      }
    });
  }, [returnToCartAfterHoldExpiry]);

  const handleExpiredBackToCart = useCallback(() => {
    returnToCartAfterHoldExpiry();
  }, [returnToCartAfterHoldExpiry]);

  useEffect(() => {
    const key = activeKey;
    const refreshId = quoteRefreshId;
    const generation = ++generationRef.current;
    selectionKeyRef.current = key;

    if (activeLines.length === 0) {
      return;
    }

    // Quote uses the same Checkout Identity and own-hold credit as ensure.
    // Wait for a server hold phase so last-unit own credit applies and loading ends.
    if (holdPhase !== "active" && holdPhase !== "bank_active") {
      return;
    }

    let active = true;
    const lines = activeLines;
    const checkoutIdentity =
      holdKeyRef.current
      ?? resolveCheckoutHoldKey(
        browserCheckoutIdempotencyStorage(),
        selectionKey,
      );

    void quoteCheckoutOrder(lines, checkoutIdentity)
      .then((result) => {
        if (!active) {
          return;
        }

        if (
          !isCurrentQuoteResponse(
            { generation, selectionKey: key },
            {
              generation: generationRef.current,
              selectionKey: selectionKeyRef.current,
            },
          )
        ) {
          return;
        }

        storeQuote(result, key, refreshId);
      })
      .catch(() => {
        if (!active) {
          return;
        }

        if (
          !isCurrentQuoteResponse(
            { generation, selectionKey: key },
            {
              generation: generationRef.current,
              selectionKey: selectionKeyRef.current,
            },
          )
        ) {
          return;
        }

        setQuoteRecord({
          status: "error",
          selectionKey: key,
          refreshId,
          code: "quote_unavailable",
          title: null,
        });
      });

    return () => {
      active = false;
    };
  }, [activeKey, activeLines, quoteRefreshId, storeQuote, holdPhase, selectionKey]);

  const readyQuote =
    quoteRecord?.status === "ready" &&
    quoteRecord.selectionKey === selectionKey &&
    quoteRecord.refreshId === quoteRefreshId
      ? quoteRecord
      : null;
  const quoteReady = readyQuote !== null;
  const resumeKey = matchingAttempt && (!quoteReady || missingAttemptKey !== matchingAttempt.key)
    ? matchingAttempt.key : null;
  const deliveryAllowed = readyQuote?.deliveryAllowed ?? false;
  const previousDelivery = submittedAttempt?.key !== missingAttemptKey &&
    hasSubmittedDeliverySelection(submittedAttempt, selectionLines);
  // Re-entering a previously accepted delivery must remain possible if that
  // order reserved the stock. A new order still needs a valid live quote.
  const deliveryDisabled = !deliveryAllowed && !previousDelivery;

  if (!previousDelivery && !resumeKey && quoteReady && appliedDeliveryAllowed !== deliveryAllowed) {
    setAppliedDeliveryAllowed(deliveryAllowed);

    if (!deliveryAllowed) {
      setValues((current) => {
        if (current.fulfillmentMethod !== "delivery") {
          return current;
        }

        return {
          ...current,
          fulfillmentMethod: "pickup",
          address: "",
        };
      });

      setTouched((current) => ({
        ...current,
        address: false,
        fulfillmentMethod: true,
      }));
    }
  }

  const emailRequired = resumeKey === null;
  const errors = getCustomerFormErrors(values, emailRequired);
  const isFormValid = Object.keys(errors).length === 0;
  const quoteError =
    quoteRecord?.status === "error" &&
    quoteRecord.selectionKey === selectionKey &&
    quoteRecord.refreshId === quoteRefreshId
      ? quoteErrorText(quoteRecord.code, quoteRecord.title, t)
      : null;
  const priceChanged =
    readyQuote !== null &&
    priceChangeNotice !== null &&
    priceChangeNotice.selectionKey === selectionKey &&
    priceChangeNotice.refreshId === quoteRefreshId;
  const quoteLoading =
    selectedItems.length > 0
    && !quoteReady
    && !quoteError
    && holdPhase !== "expired_released"
    && (holdPhase === "pending" || holdPhase === "active" || holdPhase === "bank_active");

  function markEdited(
    field: "fullName" | "phone" | "email" | "address" | "fulfillment" | "payment",
  ) {
    editedRef.current = { ...editedRef.current, [field]: true };
    setContactEdited((current) =>
      current[field] ? current : { ...current, [field]: true },
    );
  }

  function handleChange(
    field: CheckoutCustomerFormField,
    value: string,
  ) {
    if (
      field === "fullName" ||
      field === "phone" ||
      field === "email" ||
      field === "address"
    ) {
      markEdited(field);
    }
    setValues((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function handleBlur(field: CheckoutCustomerFormField) {
    setTouched((current) => ({
      ...current,
      [field]: true,
    }));
  }

  function handleFulfillmentChange(next: FulfillmentMethod) {
    if (next === "delivery" && deliveryDisabled) {
      return;
    }

    markEdited("fulfillment");
    setValues((current) => ({
      ...current,
      fulfillmentMethod: next,
      address: next === "pickup" ? "" : current.address,
      // Delivery only allows online — never leave pay_at_pickup selected.
      paymentMethod:
        next === "delivery" ? DEFAULT_PAYMENT_METHOD : current.paymentMethod,
    }));

    setTouched((current) => ({
      ...current,
      address: next === "pickup" ? false : current.address,
      fulfillmentMethod: true,
      paymentMethod: true,
    }));
  }

  function handleSubmitAttempt() {
    setSubmitAttempted(true);
  }

  async function confirmDisplayedQuote() {
    if (!readyQuote || readyQuote.selectionKey !== selectionKey) return false;
    const generation = ++generationRef.current;
    const fresh = await quoteCheckoutOrder(
      selectionLines,
      holdKeyRef.current ?? readStoredCheckoutAttempt(browserCheckoutIdempotencyStorage())?.key,
    );
    if (!isCurrentQuoteResponse(
      { generation, selectionKey },
      { generation: generationRef.current, selectionKey: selectionKeyRef.current },
    )) return false;

    if (!fresh.ok) {
      storeQuote(fresh, selectionKey, quoteRefreshId);
      setPriceChangeNotice(null);
      return false;
    }

    if (!quotePricesMatch(
      priceSnapshot(readyQuote.subtotal, readyQuote.lines),
      priceSnapshot(fresh.subtotal, fresh.lines),
    )) {
      storeQuote(fresh, selectionKey, quoteRefreshId);
      setPriceChangeNotice({ selectionKey, refreshId: quoteRefreshId });
      return false;
    }

    if (values.fulfillmentMethod === "delivery" && !fresh.deliveryAllowed) {
      storeQuote(fresh, selectionKey, quoteRefreshId);
      setPriceChangeNotice(null);
      setSubmissionError(t.deliveryMinimumRequired);
      return false;
    }
    return true;
  }

  async function handlePlaceOrder() {
    if (submitLockRef.current || isSubmitting || createdOrderId) return;
    setSubmitAttempted(true);
    if (!isFormValid || !selectionLines.length) return;
    if (holdPhase === "expired_released" || holdPhase === "bank_active") {
      setSubmissionError(
        holdPhase === "expired_released"
          ? t.orderErrorCheckoutHoldExpired
          : t.checkoutHoldBankActiveBody,
      );
      return;
    }

    const historicalPickupReplay = Boolean(
      resumeKey && continuation?.paymentMethod === "pay_at_pickup",
    );
    if (!historicalPickupReplay && acceptedTerms !== true) {
      setSubmissionError(t.orderErrorCheckoutConsentRequired);
      return;
    }
    if (
      !historicalPickupReplay &&
      !isValidFulfillmentPaymentCombination(values.fulfillmentMethod, values.paymentMethod)
    ) {
      setSubmissionError(t.orderErrorPaymentCombinationInvalid);
      return;
    }

    const purchasedIds = selectedItems.map((item) => item.id);
    submitLockRef.current = true;
    setSubmissionError(null);
    setIsSubmitting(true);

    try {
      if (!historicalPickupReplay && !await confirmDisplayedQuote()) return;
      const requestIdentity = resumeKey && continuation ? continuation : identity;
      const fulfillmentMethod =
        requestIdentity.fulfillmentMethod === "delivery" ||
        requestIdentity.fulfillmentMethod === "pickup"
          ? requestIdentity.fulfillmentMethod
          : values.fulfillmentMethod;
      const paymentMethod =
        requestIdentity.paymentMethod === "online" ||
        requestIdentity.paymentMethod === "pay_at_pickup"
          ? requestIdentity.paymentMethod
          : values.paymentMethod;
      const payload: CreateOrderInput = {
        customerName: requestIdentity.customerName,
        customerPhone: requestIdentity.customerPhone,
        customerEmail: requestIdentity.customerEmail.trim() || undefined,
        customerAddress: fulfillmentMethod === "pickup" ? null : requestIdentity.customerAddress,
        fulfillmentMethod,
        paymentMethod,
        items: selectionLines,
        confirmedQuote: historicalPickupReplay || !readyQuote ? undefined : {
          total: readyQuote.subtotal,
          lines: readyQuote.lines.map((line) => ({
            productId: line.productId,
            unitPrice: line.unitPrice,
          })),
        },
      };
      const storage = browserCheckoutIdempotencyStorage();
      const selectionHoldKey = resolveCheckoutHoldKey(storage, selectionKey);
      holdKeyRef.current = selectionHoldKey;
      const idempotencyKey = resumeKey
        ?? (paymentMethod === "online"
          ? selectionHoldKey
          : resolveCheckoutIdempotencyKey(storage, identity));
      if (paymentMethod === "online") {
        bankStartedRef.current = true;
        setSubmittedAttempt({ v: 1, key: idempotencyKey, identity: canonicalCheckoutIdempotencyIdentity(requestIdentity) });
        setMissingAttemptKey(null);
      }

      const created = await createOrder(
        payload,
        idempotencyKey,
        historicalPickupReplay ? "resume" : "create",
        paymentSimulation ? simulationChoice : undefined,
        acceptedTerms,
      );

      if (!created.success) {
        if (created.reason === "no_existing_order") {
          setSubmissionError(t[created.messageCode]);
          // The original request may still be committing. Keep its key; only
          // a separate click after a fresh displayed quote can create an order.
          setMissingAttemptKey(idempotencyKey);
          setQuoteRefreshId((current) => current + 1);
          return;
        }
        const redirectFailure =
          created.messageCode === "orderErrorPaymentStartFailed"
          || created.messageCode === "orderErrorPaymentStartReleased"
          || created.messageCode === "orderErrorPaymentAttachFailed"
          || created.messageCode === "orderErrorPaymentUnavailable";
        if (redirectFailure) {
          // No store order / no cart wipe. Clear Checkout identity so a new
          // independent purchase is possible after confirmed release or miss.
          await returnToCartAfterPaymentRedirectFailure(idempotencyKey);
          return;
        }
        setSubmissionError(t[created.messageCode]);
        if (created.stockReleased) {
          setQuoteRefreshId((current) => current + 1);
        }
        return;
      }

      const navigation = resolveCheckoutPaymentNavigation({
        paymentMethod: payload.paymentMethod,
        paymentRedirectUrl: created.paymentRedirectUrl,
        showPaymentStatus: created.showPaymentStatus,
        paymentCompleted: created.paymentCompleted,
      });

      if (navigation.type === "error") {
        await returnToCartAfterPaymentRedirectFailure(idempotencyKey);
        return;
      }

      setPriceChangeNotice(null);
      if (created.checkoutIdempotencyKey) {
        clearMatchingCheckoutIdempotencyAttempt(
          browserCheckoutIdempotencyStorage(),
          created.checkoutIdempotencyKey,
        );
        setSubmittedAttempt(null);
      }
      if (navigation.type === "bank") {
        window.location.assign(navigation.redirectUrl);
      } else if (navigation.type === "status") {
        // B (rejected) and C (completed) use the payment status page.
        // A (uncertain Create Order) returns payment_not_started + released above.
        router.push(`/checkout/payment/${created.orderId}`);
      } else {
        // Paid replay must not clear a cart that already holds a new purchase.
        if (!created.paymentCompleted) {
          if (created.purchasedLines && created.purchasedLines.length > 0) {
            removePurchasedQuantities(created.purchasedLines);
          } else {
            removeItemsByIds(purchasedIds);
          }
          if (!created.checkoutIdempotencyKey) {
            clearMatchingCheckoutIdempotencyAttempt(
              browserCheckoutIdempotencyStorage(),
              idempotencyKey,
            );
            setSubmittedAttempt(null);
          }
        }
        setCreatedOrderId(created.orderId);
        router.push(`/checkout/success/${created.orderId}`);
      }
      return;
    } catch (error) {
      console.error("Failed to create order:", error);

      const message =
        error instanceof Error && error.message.trim()
          ? localizeStorefrontMessage(error.message, t)
          : t.orderErrorGeneric;

      const code =
        error instanceof Error ? error.message.split("|")[0] : "";
      if (code === "orderErrorPriceChanged") {
        setQuoteRefreshId((current) => current + 1);
      }
      if (code === "orderErrorCheckoutHoldExpired") {
        bankStartedRef.current = false;
        returnToCartAfterHoldExpiry();
        return;
      }
      if (code !== "orderErrorCheckoutHoldExpired") {
        // Create Order may have failed before bank send; allow leave-release again
        // unless a bank-touched attempt is already in progress.
        bankStartedRef.current = Boolean(resumeKey) || bankStartedRef.current;
      }
      setSubmissionError(message);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  const visibleErrors = {
    fullName:
      touched.fullName || submitAttempted
        ? errors.fullName
        : undefined,
    email:
      touched.email || submitAttempted ? errors.email : undefined,
    phone:
      touched.phone || submitAttempted ? errors.phone : undefined,
    address:
      touched.address || submitAttempted
        ? errors.address
        : undefined,
    fulfillmentMethod:
      touched.fulfillmentMethod || submitAttempted
        ? errors.fulfillmentMethod
        : undefined,
    paymentMethod:
      touched.paymentMethod || submitAttempted
        ? errors.paymentMethod
        : undefined,
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">

      <div className="mb-10">

        <h1 className="text-4xl font-bold">
          {t.checkoutTitle}
        </h1>

        <p className="mt-2 text-zinc-500 dark:text-zinc-400">
          {t.checkoutDescription}
        </p>

      </div>

      {selectedItems.length > 0 ? (
        <CheckoutHoldTimer
          phase={holdPhase}
          expiresAt={holdExpiresAt}
          onExpired={handleHoldExpired}
          onExpiredBackToCart={handleExpiredBackToCart}
        />
      ) : null}
      {holdError && holdPhase !== "expired_released" ? (
        <div className="mb-6 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {holdError}
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-3">

        <div className="lg:col-span-2">
          {paymentSimulation ? (
            <fieldset className="mb-6 rounded-2xl border border-amber-500/40 p-4">
              <legend className="px-2 text-sm font-semibold">სატესტო საბანკო პასუხი</legend>
              <div className="mt-2 grid gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="checkout-simulation"
                    checked={simulationChoice === "http400"}
                    onChange={() => setSimulationChoice("http400")}
                  />
                  A. HTTP 400 — uncertain; რეზერვის გათავისუფლება + ფინანსური ჩანაწერი
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="checkout-simulation"
                    checked={simulationChoice === "rejected"}
                    onChange={() => setSimulationChoice("rejected")}
                  />
                  B. დადასტურებული rejected — რეზერვის გათავისუფლება
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="checkout-simulation"
                    checked={simulationChoice === "completed"}
                    onChange={() => setSimulationChoice("completed")}
                  />
                  C. დადასტურებული completed — ერთი შეკვეთა
                </label>
              </div>
            </fieldset>
          ) : null}
          <CustomerInformationForm
            values={values}
            errors={visibleErrors}
            emailRequired={emailRequired}
            onChange={handleChange}
            onBlur={handleBlur}
            onFulfillmentChange={handleFulfillmentChange}
            onSubmitAttempt={handleSubmitAttempt}
            deliveryDisabled={deliveryDisabled}
          />
        </div>

        <div>
          <OrderSummary
            resuming={Boolean(resumeKey)}
            isFormValid={
              isFormValid
              && holdPhase === "active"
              && !holdError
            }
            isSubmitting={isSubmitting}
            submissionError={submissionError}
            createdOrderId={createdOrderId}
            quoteReady={quoteReady && holdPhase === "active"}
            quoteLoading={quoteLoading}
            quoteLines={!resumeKey && readyQuote ? readyQuote.lines : null}
            quoteSubtotal={!resumeKey && readyQuote ? readyQuote.subtotal : null}
            quoteError={quoteError}
            priceChanged={priceChanged}
            fulfillmentMethod={values.fulfillmentMethod}
            acceptedTerms={acceptedTerms}
            onAcceptedTermsChange={setAcceptedTerms}
            onPlaceOrder={handlePlaceOrder}
          />
        </div>

      </div>

    </div>
  );
}
