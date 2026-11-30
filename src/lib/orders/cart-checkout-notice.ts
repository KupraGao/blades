/**
 * One-shot cart banner after Checkout hold expiry or bank-redirect failure.
 * Cart contents are never cleared by these notices.
 */

export const CART_CHECKOUT_NOTICE_KEY = "blades.cart.notice.v1";

export type CartCheckoutNoticeCode =
  | "checkout_hold_expired"
  | "payment_redirect_unavailable";

export type CartCheckoutNotice = {
  v: 1;
  code: CartCheckoutNoticeCode;
};

export type CartCheckoutNoticeStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function browserCartCheckoutNoticeStorage(): CartCheckoutNoticeStorage {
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

export function writeCartCheckoutNotice(
  storage: CartCheckoutNoticeStorage,
  code: CartCheckoutNoticeCode,
) {
  try {
    storage.setItem(
      CART_CHECKOUT_NOTICE_KEY,
      JSON.stringify({ v: 1, code } satisfies CartCheckoutNotice),
    );
  } catch {
    // Cart can still open without the banner.
  }
}

function parseCartCheckoutNotice(raw: string): CartCheckoutNoticeCode | null {
  try {
    const parsed = JSON.parse(raw) as Partial<CartCheckoutNotice>;
    if (
      parsed.v === 1
      && (parsed.code === "checkout_hold_expired"
        || parsed.code === "payment_redirect_unavailable")
    ) {
      return parsed.code;
    }
  } catch {
    return null;
  }
  return null;
}

/** Read without clearing — safe for React Strict Mode double-invoke. */
export function readCartCheckoutNotice(
  storage: CartCheckoutNoticeStorage,
): CartCheckoutNoticeCode | null {
  let raw: string | null;
  try {
    raw = storage.getItem(CART_CHECKOUT_NOTICE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  return parseCartCheckoutNotice(raw);
}

export function clearCartCheckoutNotice(storage: CartCheckoutNoticeStorage) {
  try {
    storage.removeItem(CART_CHECKOUT_NOTICE_KEY);
  } catch {
    // Banner may still show from in-memory state.
  }
}

/**
 * One-shot read that clears storage.
 * Prefer read + clear in Cart UI so Strict Mode remount keeps the banner.
 */
export function consumeCartCheckoutNotice(
  storage: CartCheckoutNoticeStorage,
): CartCheckoutNoticeCode | null {
  const code = readCartCheckoutNotice(storage);
  if (code) clearCartCheckoutNotice(storage);
  return code;
}
