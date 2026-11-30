import { orderError } from "@/lib/i18n/localize-storefront-message";
import { quoteSelectionKey } from "./quote-checkout-display";

// Checkout submission identity. This is not the Bank of Georgia
// Idempotency-Key and it is not sent to the bank.

const CHECKOUT_IDEMPOTENCY_KEY_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Canonical Approach B client Checkout Identity (selection-stable UUID). */
const IDENTITY_STORAGE_KEY = "blades.checkout.identity.v1";
/** @deprecated Dual-read only during migration from pre-Approach-B clients. */
const STORAGE_KEY = "blades.checkout.idempotency.v1";
/** @deprecated Dual-read only during migration from pre-Approach-B clients. */
const HOLD_STORAGE_KEY = "blades.checkout.hold.v1";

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

/**
 * Clears the browser checkout attempt only when it still holds this exact key.
 * Prevents an old paid Payment/Success page from wiping a newer checkout key.
 */
export function clearMatchingCheckoutIdempotencyAttempt(
  storage: CheckoutIdempotencyStorage,
  idempotencyKey: string,
): boolean {
  let expected: string;
  try {
    expected = assertCheckoutIdempotencyKey(idempotencyKey);
  } catch {
    return false;
  }

  const stored = readStoredCheckoutAttempt(storage);
  if (!stored || stored.key !== expected) {
    clearMatchingCheckoutHoldKey(storage, expected);
    return false;
  }

  clearCheckoutIdempotencyAttempt(storage);
  clearMatchingCheckoutHoldKey(storage, expected);
  return true;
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

export type StoredCheckoutHoldKey = {
  v: 1;
  key: string;
  itemsKey: string;
};

export type StoredCheckoutIdentityRecord = {
  v: 1;
  key: string;
  itemsKey: string;
  /** Optional contact fingerprint; contact edits must not remint `key`. */
  identity?: string | null;
};

function writeCheckoutIdentity(
  storage: CheckoutIdempotencyStorage,
  record: StoredCheckoutIdentityRecord,
) {
  try {
    storage.setItem(IDENTITY_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Current page view can still proceed without durable storage.
  }
  // Collapse legacy dual SoT once the canonical identity is written.
  try {
    storage.removeItem(HOLD_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function readLegacyHold(
  storage: CheckoutIdempotencyStorage,
  itemsKey: string,
): StoredCheckoutHoldKey | null {
  let raw: string | null;
  try {
    raw = storage.getItem(HOLD_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCheckoutHoldKey>;
    if (
      parsed.v === 1
      && typeof parsed.key === "string"
      && typeof parsed.itemsKey === "string"
      && parsed.itemsKey === itemsKey
    ) {
      return {
        v: 1,
        key: assertCheckoutIdempotencyKey(parsed.key),
        itemsKey: parsed.itemsKey,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function readCanonicalIdentity(
  storage: CheckoutIdempotencyStorage,
  itemsKey: string,
): StoredCheckoutIdentityRecord | null {
  let raw: string | null;
  try {
    raw = storage.getItem(IDENTITY_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCheckoutIdentityRecord>;
    if (
      parsed.v === 1
      && typeof parsed.key === "string"
      && typeof parsed.itemsKey === "string"
      && parsed.itemsKey === itemsKey
    ) {
      return {
        v: 1,
        key: assertCheckoutIdempotencyKey(parsed.key),
        itemsKey: parsed.itemsKey,
        identity:
          typeof parsed.identity === "string" ? parsed.identity : null,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Stable Checkout Identity for the cart selection. Contact edits must not mint
 * a new key or reset the 5-minute timer; only a different cart selection does.
 * Dual-reads legacy hold.v1 / idempotency.v1 and writes identity.v1.
 */
export function resolveCheckoutHoldKey(
  storage: CheckoutIdempotencyStorage,
  itemsKey: string,
  createKey: () => string = createCheckoutIdempotencyKey,
): string {
  const canonical = readCanonicalIdentity(storage, itemsKey);
  if (canonical) {
    return canonical.key;
  }

  const legacyHold = readLegacyHold(storage, itemsKey);
  if (legacyHold) {
    writeCheckoutIdentity(storage, {
      v: 1,
      key: legacyHold.key,
      itemsKey,
    });
    return legacyHold.key;
  }

  // Active bank attempt must not lose identity: reuse legacy idempotency key
  // when its cart selection still matches.
  const legacyAttempt = readStoredCheckoutAttempt(storage);
  if (legacyAttempt) {
    try {
      const previous = JSON.parse(legacyAttempt.identity) as {
        items?: CheckoutIdempotencyItem[];
      };
      if (
        Array.isArray(previous.items)
        && quoteSelectionKey(previous.items) === itemsKey
      ) {
        writeCheckoutIdentity(storage, {
          v: 1,
          key: legacyAttempt.key,
          itemsKey,
          identity: legacyAttempt.identity,
        });
        return legacyAttempt.key;
      }
    } catch {
      // Fall through and mint.
    }
  }

  const key = assertCheckoutIdempotencyKey(createKey());
  writeCheckoutIdentity(storage, { v: 1, key, itemsKey });
  return key;
}

export function clearCheckoutHoldKey(storage: CheckoutIdempotencyStorage) {
  try {
    storage.removeItem(IDENTITY_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
  try {
    storage.removeItem(HOLD_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

/**
 * After a confirmed prepared-hold release, drop client checkout identity so the
 * next Checkout enter mints a new key. Never call this for bank_active attempts.
 */
export function clearReleasedCheckoutClientState(
  storage: CheckoutIdempotencyStorage,
  idempotencyKey: string | null,
) {
  if (idempotencyKey) {
    clearMatchingCheckoutIdempotencyAttempt(storage, idempotencyKey);
    clearMatchingCheckoutHoldKey(storage, idempotencyKey);
  }
  clearCheckoutHoldKey(storage);
}

export function clearMatchingCheckoutHoldKey(
  storage: CheckoutIdempotencyStorage,
  idempotencyKey: string,
): boolean {
  let expected: string;
  try {
    expected = assertCheckoutIdempotencyKey(idempotencyKey);
  } catch {
    return false;
  }

  const keysToRead = [IDENTITY_STORAGE_KEY, HOLD_STORAGE_KEY];
  for (const storageKey of keysToRead) {
    let raw: string | null;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      continue;
    }
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw) as Partial<StoredCheckoutHoldKey>;
      if (parsed.v !== 1 || typeof parsed.key !== "string") continue;
      if (assertCheckoutIdempotencyKey(parsed.key) !== expected) continue;
      clearCheckoutHoldKey(storage);
      return true;
    } catch {
      // try next key
    }
  }
  return false;
}
