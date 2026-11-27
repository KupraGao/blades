import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  canReadCheckoutOrder,
  GUEST_CLAIM_PAYMENT_FILTER,
  isCheckoutPaymentInProgress,
} from "./checkout-order-access";
import { validateOrder, type CreateOrderInput } from "./validate-order";
import { getCustomerFormErrors } from "../../components/checkout/form/validate-customer-form";
import { initialCheckoutCustomerFormValues } from "../../components/checkout/form/types";

test("new checkout requires an email on the client and server", () => {
  const values = {
    ...initialCheckoutCustomerFormValues,
    fullName: "Fixture Customer",
    phone: "555000123",
    fulfillmentMethod: "pickup" as const,
    paymentMethod: "online" as const,
  };
  const order: CreateOrderInput = {
    customerName: values.fullName,
    customerPhone: values.phone,
    fulfillmentMethod: values.fulfillmentMethod,
    paymentMethod: values.paymentMethod,
    items: [{ productId: "fixture", quantity: 1 }],
  };

  assert.equal(getCustomerFormErrors(values).email, "validationEmailRequired");
  assert.throws(() => validateOrder(order), { message: "validationEmailRequired" });
  assert.throws(() => validateOrder({ ...order, customerEmail: "   " }), {
    message: "validationEmailRequired",
  });
  assert.equal(getCustomerFormErrors({ ...values, email: "invalid" }).email, "validationEmailInvalid");
  assert.throws(() => validateOrder({ ...order, customerEmail: "invalid" }), {
    message: "validationEmailInvalid",
  });
  assert.doesNotThrow(() => validateOrder({ ...order, customerEmail: " buyer@example.test " }));
  assert.throws(
    () => validateOrder({ ...order, paymentMethod: "pay_at_pickup", customerEmail: "buyer@example.test" }),
    { message: "orderErrorPaymentMethodInvalid" },
  );
  assert.doesNotThrow(() => validateOrder({
    ...order,
    fulfillmentMethod: "delivery",
    customerAddress: "Rustaveli 1",
    customerEmail: "buyer@example.test",
  }));

  // Resuming an existing order keeps the original contact data for comparison.
  const oldAttempt = { ...order, paymentMethod: "online" as const };
  assert.equal(getCustomerFormErrors({ ...values, paymentMethod: "online" }, false).email, undefined);
  assert.doesNotThrow(() => validateOrder(oldAttempt, "resume"));
  assert.throws(() => validateOrder(oldAttempt, "create"), { message: "validationEmailRequired" });
});

test("guest proof permits only unclaimed orders and account access requires the owner", () => {
  assert.equal(canReadCheckoutOrder(null, null, false), false);
  assert.equal(canReadCheckoutOrder(null, null, true), true);
  assert.equal(canReadCheckoutOrder(null, "owner", false), false);
  assert.equal(canReadCheckoutOrder("owner", null, true), false);
  assert.equal(canReadCheckoutOrder("owner", "other", true), false);
  assert.equal(canReadCheckoutOrder("owner", "owner", false), true);
});

test("guest claim leaves a resumable online order with its original owner", () => {
  const online = { payment_method: "online", status: "pending", payment_status: "unpaid" };
  assert.equal(isCheckoutPaymentInProgress(online), true);
  assert.equal(isCheckoutPaymentInProgress({ ...online, payment_status: "pending" }), true);
  assert.equal(isCheckoutPaymentInProgress({ ...online, payment_status: "paid" }), false);
  assert.equal(isCheckoutPaymentInProgress({ ...online, status: "cancelled" }), false);
  assert.equal(isCheckoutPaymentInProgress({ ...online, payment_method: "pay_at_pickup" }), false);
  assert.equal(isCheckoutPaymentInProgress({ ...online, payment_method: null }), false);
  assert.match(GUEST_CLAIM_PAYMENT_FILTER, /payment_status\.not\.in\.\(unpaid,pending\)/);
});

test("claimed orders ignore a guest proof on success and payment reads", () => {
  const success = readFileSync(
    new URL("../../actions/orders/get-checkout-success-order.ts", import.meta.url),
    "utf8",
  );
  const payment = readFileSync(
    new URL("./read-checkout-payment-status.ts", import.meta.url),
    "utf8",
  );
  const account = readFileSync(
    new URL("../../actions/orders/get-customer-order.ts", import.meta.url),
    "utf8",
  );

  assert.match(success, /canReadCheckoutOrder\(order\.user_id, sessionUserId, hasGuestProof\)/);
  assert.match(payment, /canReadCheckoutOrder\(data\.user_id, user\?\.id \?\? null, hasGuestProof\)/);
  assert.match(account, /\.eq\("user_id", user\.id\)/);
  assert.doesNotMatch(success, /verifyOrderAccessProof\(id\)[\s\S]*return \{\s*\.\.\.order/);
  assert.doesNotMatch(account, /verifyOrderAccessProof/);
});
