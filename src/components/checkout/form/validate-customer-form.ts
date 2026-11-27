import type {
  CheckoutCustomerFormErrors,
  CheckoutCustomerFormField,
  CheckoutCustomerFormValues,
} from "./types";
import { ka } from "@/dictionaries/ka";
import { getCheckoutEmailError } from "@/lib/orders/validate-order";

type DictionaryKey = keyof typeof ka;

// =====================================
// FIELD VALIDATION (returns dictionary keys)
// =====================================

export function getCustomerFieldError(
  field: CheckoutCustomerFormField,
  values: CheckoutCustomerFormValues,
  emailRequired = true,
): DictionaryKey | undefined {
  if (field === "fulfillmentMethod") {
    if (
      values.fulfillmentMethod !== "delivery" &&
      values.fulfillmentMethod !== "pickup"
    ) {
      return "validationFulfillmentRequired";
    }
    return undefined;
  }

  if (field === "paymentMethod") {
    if (
      values.paymentMethod !== "online" &&
      values.paymentMethod !== "pay_at_pickup"
    ) {
      return "validationPaymentRequired";
    }

    if (
      values.fulfillmentMethod === "delivery" &&
      values.paymentMethod !== "online"
    ) {
      return "validationPaymentCombinationInvalid";
    }

    return undefined;
  }

  const value = values[field].trim();

  switch (field) {
    case "fullName":
      if (!value) return "validationFullNameRequired";
      if (value.length < 2) {
        return "validationFullNameMin";
      }
      return undefined;

    case "email":
      return getCheckoutEmailError(value, emailRequired);

    case "phone":
      if (!value) return "validationPhoneRequired";
      if (value.length < 9) {
        return "validationPhoneMin";
      }
      return undefined;

    case "address":
      if (values.fulfillmentMethod !== "delivery") {
        return undefined;
      }
      if (!value) return "validationAddressRequired";
      if (value.length < 5) {
        return "validationAddressMin";
      }
      return undefined;

    default:
      return undefined;
  }
}

// =====================================
// FORM VALIDATION
// =====================================

export function getCustomerFormErrors(
  values: CheckoutCustomerFormValues,
  emailRequired = true,
): CheckoutCustomerFormErrors {
  const fields: CheckoutCustomerFormField[] = [
    "fullName",
    "email",
    "phone",
    "address",
    "fulfillmentMethod",
    "paymentMethod",
  ];

  const errors: CheckoutCustomerFormErrors = {};

  for (const field of fields) {
    const error = getCustomerFieldError(field, values, emailRequired);
    if (error) {
      errors[field] = error;
    }
  }

  return errors;
}
