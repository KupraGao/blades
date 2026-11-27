import { orderError } from "@/lib/i18n/localize-storefront-message";
import { quoteSelectionKey } from "./quote-checkout-display";

// Checkout submission identity. This is not the Bank of Georgia
// Idempotency-Key and it is not sent to the bank.

const CHECKOUT_IDEMPOTENCY_KEY_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const STORAGE_KEY = "blades.checkout.idempotency.v1";

export type CheckoutIdempotencyItem = {
  productId: string;
  quantity: number;
};

export type CheckoutIdempotencyIdentity = {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  fulfillmentMethod: string;
  paymentMethod: string;
  items: CheckoutIdempotencyItem[];
};

export type CheckoutIdempotencyStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export type StoredCheckoutAttempt = {
  v: 1;
  key: string;
  identity: string;
};

export function assertCheckoutIdempotencyKey(value: unknown): string {
  if (typeof value !== "string") {
    throw orderError("orderErrorInvalidIdempotencyKey");
  }

  const key = value.trim().toLowerCase();
  if (!CHECKOUT_IDEMPOTENCY_KEY_V4.test(key)) {
    throw orderError("orderErrorInvalidIdempotencyKey");
  }

  return key;
}

export function createCheckoutIdempotencyKey(): string {
  const generated = globalThis.crypto?.randomUUID?.();
  return assertCheckoutIdempotencyKey(generated);
}

export function canonicalCheckoutIdempotencyIdentity(
  identity: CheckoutIdempotencyIdentity,
): string {
  const quantities = new Map<string, number>();

  for (const item of identity.items) {
    const productId = item.productId.trim();
    quantities.set(
      productId,
      (quantities.get(productId) ?? 0) + item.quantity,
    );
  }

  const items = Array.from(quantities.entries())
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId))
    .map(([productId, quantity]) => ({ productId, quantity }));

  return JSON.stringify({
    customerName: identity.customerName.trim(),
    customerPhone: identity.customerPhone.trim(),
    customerEmail: identity.customerEmail.trim(),
    customerAddress: identity.customerAddress.trim(),
    fulfillmentMethod: identity.fulfillmentMethod,
    paymentMethod: identity.paymentMethod,
    items,
  });
}

export type CheckoutContactPrefill = {
  fullName: string;
  phone: string;
  email: string;
  address: string;
};

export type CheckoutContactEdits = {
  fullName: boolean;
  phone: boolean;
  email: boolean;
  address: boolean;
  fulfillment?: boolean;
  payment?: boolean;
};

export type CheckoutMethodDefaults = {
  fulfillmentMethod: string;
  paymentMethod: string;
};

type StoredCheckoutIdentity = CheckoutContactPrefill & {
  fulfillmentMethod: string;
  paymentMethod: string;
};

function isStoredFulfillment(value: unknown): value is "delivery" | "pickup" {
  return value === "delivery" || value === "pickup";
}

function isStoredPayment(value: unknown): value is "online" | "pay_at_pickup" {
  return value === "online" || value === "pay_at_pickup";
}

function storedIdentityFields(identity: string): StoredCheckoutIdentity | null {
  try {
    const parsed = JSON.parse(identity) as Partial<Record<string, unknown>>;
    if (
      typeof parsed.customerName !== "string" ||
      typeof parsed.customerPhone !== "string" ||
      typeof parsed.customerEmail !== "string" ||
      typeof parsed.customerAddress !== "string" ||
      !isStoredFulfillment(parsed.fulfillmentMethod) ||
      !isStoredPayment(parsed.paymentMethod)
    ) {
      return null;
    }

    return {
      fullName: parsed.customerName,
      phone: parsed.customerPhone,
      email: parsed.customerEmail,
      address: parsed.customerAddress,
      fulfillmentMethod: parsed.fulfillmentMethod,
      paymentMethod: parsed.paymentMethod,
    };
  } catch {
    return null;
  }
}

// A reload or profile prefill must not mint a new checkout key.
// Fields still equal to their system value are put back to the stored attempt.
// A field the customer changed, or a different cart, does not continue it.
export function continuationIdentity(input: {
  form: CheckoutIdempotencyIdentity;
  storedIdentity: string | null;
  prefill?: CheckoutContactPrefill;
  defaults?: CheckoutMethodDefaults;
  edited?: CheckoutContactEdits;
}): CheckoutIdempotencyIdentity | null {
  if (!input.storedIdentity) return null;
  if (canonicalCheckoutIdempotencyIdentity(input.form) === input.storedIdentity) {
    return input.form;
  }
  if (!input.prefill && !input.defaults) return null;

  const stored = storedIdentityFields(input.storedIdentity);
  if (!stored) return null;

  const edited = input.edited;
  const baseline = {
    fullName: input.prefill?.fullName ?? "",
    phone: input.prefill?.phone ?? "",
    email: input.prefill?.email ?? "",
    address: input.prefill?.address ?? "",
  };
  const fulfillmentMethod =
    !edited?.fulfillment &&
    input.defaults &&
    input.form.fulfillmentMethod === input.defaults.fulfillmentMethod
      ? stored.fulfillmentMethod
      : input.form.fulfillmentMethod;
  const paymentMethod =
    !edited?.payment &&
    input.defaults &&
    input.form.paymentMethod === input.defaults.paymentMethod
      ? stored.paymentMethod
      : input.form.paymentMethod;
  const seenAddressBaseline = input.form.fulfillmentMethod === "pickup"
    ? ""
    : baseline.address;
  const candidate: CheckoutIdempotencyIdentity = {
    ...input.form,
    fulfillmentMethod,
    paymentMethod,
    customerName:
      !edited?.fullName && input.form.customerName === baseline.fullName
        ? stored.fullName
        : input.form.customerName,
    customerPhone:
      !edited?.phone && input.form.customerPhone === baseline.phone
        ? stored.phone
        : input.form.customerPhone,
    customerEmail:
      !edited?.email && input.form.customerEmail === baseline.email
        ? stored.email
        : input.form.customerEmail,
    customerAddress:
      !edited?.address && input.form.customerAddress === seenAddressBaseline
        ? stored.address
        : input.form.customerAddress,
  };

  return canonicalCheckoutIdempotencyIdentity(candidate) === input.storedIdentity
    ? candidate
    : null;
}

export function readStoredCheckoutAttempt(
  storage: CheckoutIdempotencyStorage,
): StoredCheckoutAttempt | null {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<StoredCheckoutAttempt>;
    if (
      parsed.v !== 1 ||
      typeof parsed.key !== "string" ||
      typeof parsed.identity !== "string"
    ) {
      return null;
    }

    return {
      v: 1,
      key: assertCheckoutIdempotencyKey(parsed.key),
      identity: parsed.identity,
    };
  } catch {
    return null;
  }
}

function writeStoredAttempt(
  storage: CheckoutIdempotencyStorage,
  attempt: StoredCheckoutAttempt,
) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(attempt));
  } catch {
    // The current attempt can still proceed. Refresh reuse needs storage.
  }
}

export function hasSubmittedDeliverySelection(
  attempt: StoredCheckoutAttempt | null,
  items: CheckoutIdempotencyItem[],
): boolean {
  if (!attempt || !items.length) return false;
  try {
    const previous = JSON.parse(attempt.identity);
    return previous.fulfillmentMethod === "delivery" &&
      previous.paymentMethod === "online" && Array.isArray(previous.items) &&
      quoteSelectionKey(previous.items) === quoteSelectionKey(items);
  } catch {
    return false;
  }
}

export function resolveCheckoutIdempotencyKey(
  storage: CheckoutIdempotencyStorage,
  identity: CheckoutIdempotencyIdentity,
  createKey: () => string = createCheckoutIdempotencyKey,
): string {
  const canonical = canonicalCheckoutIdempotencyIdentity(identity);
  const stored = readStoredCheckoutAttempt(storage);

  if (stored && stored.identity === canonical) {
    return stored.key;
  }

  const key = assertCheckoutIdempotencyKey(createKey());
  writeStoredAttempt(storage, {
    v: 1,
    key,
    identity: canonical,
  });
  return key;
}

export function clearCheckoutIdempotencyAttempt(
  storage: CheckoutIdempotencyStorage,
) {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // A later attempt with the same identity would reuse the key.
  }
}

export function browserCheckoutIdempotencyStorage(): CheckoutIdempotencyStorage {
  return {
    getItem: (key) => sessionStorage.getItem(key),
    setItem: (key, value) => {
      sessionStorage.setItem(key, value);
    },
    removeItem: (key) => {
      sessionStorage.removeItem(key);
    },
  };
}
