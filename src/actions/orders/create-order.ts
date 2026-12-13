"use server";

import { revalidatePath } from "next/cache";

import { registrationConsentData } from "@/lib/auth/registration-consent";
import { createAdminClient } from "@/lib/supabase/admin";

import {
  CreateOrderInput,
  consolidateOrderItems,
  validateOrder,
} from "@/lib/orders/validate-order";
import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";
import {
  beginOnlineCheckout,
  readPaidLegacyCheckoutOrder,
  startOnlineAttemptPayment,
} from "@/lib/orders/online-checkout";
import {
  findExistingPayAtPickupOrder,
  findSubmittedOnlineOrder,
} from "@/lib/orders/find-submitted-online-order";
import { initiateOnlineBogPayment } from "@/lib/orders/initiate-online-bog-payment";
import { releaseUnsentOnlineOrder } from "@/lib/orders/release-unsent-online-order";
import { readBankOrderDispatch } from "@/lib/payments/bog/bank-order-dispatch";
import { readCheckoutSimulationScenario } from "@/lib/payments/bog/checkout-payment-simulation";
import {
  assertOrderAccessSecretConfigured,
  issueOrderAccessProof,
} from "@/lib/orders/order-access-proof";
import { readBankPaymentRedirectUrl } from "@/lib/payments/bog/payment-redirect";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { orderError } from "@/lib/i18n/localize-storefront-message";

// =================================================
// CREATE ORDER
// =================================================

const PAYMENT_NOT_STARTED_MESSAGE_CODES = [
  "orderErrorPaymentStartFailed",
  "orderErrorPaymentAttachFailed",
  "orderErrorPaymentAlreadyStarted",
  "orderErrorPaymentConflict",
  "orderErrorPaymentUnavailable",
] as const;

export type PaymentNotStartedMessageCode =
  | (typeof PAYMENT_NOT_STARTED_MESSAGE_CODES)[number]
  | "orderErrorPaymentStartReleased";

export type CreateOrderResult =
  | {
      success: false;
      reason: "no_existing_order";
      messageCode: "checkoutResumeNotFound";
      stockReleased: false;
    }
  | {
      success: true;
      orderId: string;
      paymentRedirectUrl?: string;
      showPaymentStatus?: boolean;
      /** Server-confirmed paid terminal for this checkout key. */
      paymentCompleted?: boolean;
      /** Exact key the client may clear after this paid terminal. */
      checkoutIdempotencyKey?: string;
      purchasedLines?: { productId: string; quantity: number }[];
    }
  | {
      success: false;
      reason: "payment_not_started";
      messageCode: PaymentNotStartedMessageCode;
      stockReleased: boolean;
    };

function readPaymentNotStartedMessageCode(
  error: unknown,
): PaymentNotStartedMessageCode | null {
  if (!(error instanceof Error)) {
    return null;
  }

  const code = error.message.split("|")[0];

  if ((PAYMENT_NOT_STARTED_MESSAGE_CODES as readonly string[]).includes(code)) {
    return code as PaymentNotStartedMessageCode;
  }

  return null;
}

function paymentNotStarted(
  messageCode: PaymentNotStartedMessageCode,
  stockReleased = false,
): CreateOrderResult {
  return {
    success: false,
    reason: "payment_not_started",
    messageCode,
    stockReleased,
  };
}

export async function createOrder(
  order: CreateOrderInput,
  idempotencyKey: string,
  mode: "create" | "resume" = "create",
  simulation?: unknown,
  acceptedTerms = false,
): Promise<CreateOrderResult> {
  if (mode !== "resume" && mode !== "create") {
    return paymentNotStarted("orderErrorPaymentUnavailable");
  }

  // A historical pay-at-pickup attempt can only return its existing order.
  // It must not reach create_checkout_order or start a bank payment.
  if (order.paymentMethod === "pay_at_pickup") {
    assertOrderAccessSecretConfigured();
    const checkoutIdempotencyKey = assertCheckoutIdempotencyKey(idempotencyKey);
    const supabase = createAdminClient();
    const authUser = await getAuthUser();
    const ownerUserId = authUser?.id ?? null;
    const existing = await findExistingPayAtPickupOrder(
      supabase,
      order,
      checkoutIdempotencyKey,
      ownerUserId,
    );
    if (!existing) {
      return {
        success: false,
        reason: "no_existing_order",
        messageCode: "checkoutResumeNotFound",
        stockReleased: false,
      };
    }
    if (!ownerUserId) await issueOrderAccessProof(existing.orderId);
    return { success: true, orderId: existing.orderId };
  }

  // Only resume can use a legacy empty email. Its existing-order lookup
  // checks the original checkout identity and cannot create an order.
  validateOrder(order, mode);

  // A new online checkout stores the current terms version and the database
  // clock. The browser only answers whether the checkbox was checked.
  // Historical pay-at-pickup replay does not start a checkout.
  if (mode === "create" && order.paymentMethod === "online") {
    const consent = registrationConsentData(acceptedTerms);
    if (!consent.ok) {
      throw orderError("orderErrorCheckoutConsentRequired");
    }
  }

  // Fail closed before writes if guest success proof cannot be issued.
  assertOrderAccessSecretConfigured();

  const checkoutIdempotencyKey = assertCheckoutIdempotencyKey(idempotencyKey);

  const supabase = createAdminClient();

  const consolidatedItems = consolidateOrderItems(
    order.items,
  );

  // Never from CreateOrderInput. Guest → null; customer → session id.
  const authUser = await getAuthUser();
  const ownerUserId = authUser?.id ?? null;

  const input = {
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerEmail: order.customerEmail,
    customerAddress: order.customerAddress,
    customerNote: order.customerNote,
    fulfillmentMethod: order.fulfillmentMethod,
    paymentMethod: order.paymentMethod,
    userId: ownerUserId,
    items: consolidatedItems,
    idempotencyKey: checkoutIdempotencyKey,
    confirmedQuote: order.confirmedQuote,
  };
  let orderId: string;
  if (mode === "resume") {
    const previous = await findSubmittedOnlineOrder(supabase, order, checkoutIdempotencyKey, ownerUserId);
    if (!previous) {
      return { success: false, reason: "no_existing_order", messageCode: "checkoutResumeNotFound", stockReleased: false };
    }
    if (previous.state === "released") return paymentNotStarted("orderErrorPaymentStartReleased", true);
    if (previous.state === "closed") return paymentNotStarted("orderErrorPaymentUnavailable");
    orderId = previous.orderId;
    if (previous.state === "status") {
      if (!ownerUserId) await issueOrderAccessProof(orderId);
      return { success: true, orderId, showPaymentStatus: true };
    }
  } else if (order.paymentMethod === "online") {
    if (!order.confirmedQuote) {
      throw orderError("orderErrorPriceNotConfirmed");
    }
    const started = await beginOnlineCheckout(supabase, input);
    if (started.kind === "legacy_order") {
      const paid = await readPaidLegacyCheckoutOrder(
        supabase,
        started.orderId,
        checkoutIdempotencyKey,
      );
      if (paid) {
        if (!ownerUserId) await issueOrderAccessProof(paid.orderId);
        return {
          success: true,
          orderId: paid.orderId,
          paymentCompleted: true,
          checkoutIdempotencyKey,
        };
      }
      orderId = started.orderId;
    } else if (started.kind === "already_paid") {
      if (!ownerUserId) await issueOrderAccessProof(started.orderId);
      return {
        success: true,
        orderId: started.orderId,
        paymentCompleted: true,
        checkoutIdempotencyKey,
      };
    } else if (started.kind === "redirect_ready") {
      if (!ownerUserId) await issueOrderAccessProof(started.checkoutId);
      return {
        success: true,
        orderId: started.checkoutId,
        paymentRedirectUrl: started.redirectUrl,
        purchasedLines: started.lines,
      };
    } else if (started.kind === "awaiting" || started.kind === "needs_review") {
      if (!ownerUserId) await issueOrderAccessProof(started.checkoutId);
      return {
        success: true,
        orderId: started.checkoutId,
        showPaymentStatus: true,
        purchasedLines: started.lines,
      };
    } else {
      if (!ownerUserId) await issueOrderAccessProof(started.checkoutId);
      const payment = await startOnlineAttemptPayment(
        supabase,
        started.attemptId,
        started.checkoutId,
        readCheckoutSimulationScenario(simulation),
      );
      if (payment.type === "released") {
        return paymentNotStarted("orderErrorPaymentStartReleased", true);
      }
      if (payment.type === "status") {
        return {
          success: true,
          orderId: started.checkoutId,
          showPaymentStatus: true,
          purchasedLines: started.lines,
        };
      }
      return {
        success: true,
        orderId: started.checkoutId,
        paymentRedirectUrl: payment.redirectUrl,
        purchasedLines: started.lines,
      };
    }
  } else {
    throw orderError("orderErrorPaymentMethodInvalid");
  }

  revalidatePath("/admin/orders");
  if (ownerUserId) {
    revalidatePath("/account");
  }

  // Issued only after the transactional RPC succeeds.
  // UUID alone must not authorize success PII.
  if (!ownerUserId) await issueOrderAccessProof(orderId);

  if (order.paymentMethod === "online") {
    try {
      const payment = await initiateOnlineBogPayment(orderId);
      const paymentRedirectUrl = readBankPaymentRedirectUrl(
        payment.redirectUrl,
      );

      if (!paymentRedirectUrl) {
        return paymentNotStarted("orderErrorPaymentStartFailed");
      }

      return {
        success: true,
        orderId,
        paymentRedirectUrl,
      };
    } catch (error) {
      const messageCode = readPaymentNotStartedMessageCode(error);

      if (!messageCode) {
        throw error;
      }

      const stockReleased =
        readBankOrderDispatch(error) === "unsent"
          ? await releaseUnsentOnlineOrder(orderId)
          : false;

      return paymentNotStarted(
        stockReleased ? "orderErrorPaymentStartReleased" : messageCode,
        stockReleased,
      );
    }
  }

  return {
    success: true,
    orderId,
  };
}
