import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

import { assertCheckoutIdempotencyKey } from "@/lib/orders/checkout-idempotency-key";

// =================================================
// CHECKOUT ACCESS PROOF (guest + session ownership)
// =================================================
// HMAC-signed httpOnly cookie bound to one Checkout Identity.
// Checkout UUID alone is not authorization when reading holds via
// service_role. Authenticated owners still match checkouts.user_id.
// Reuses ORDER_ACCESS_SECRET (server-only).
// =================================================

const TTL_SECONDS = 60 * 30; // 30 minutes — covers hold + payment window
const COOKIE_PREFIX = "checkout_access_";

function cookieNameForCheckout(idempotencyKey: string) {
  return `${COOKIE_PREFIX}${idempotencyKey}`;
}

function getCheckoutAccessSecret(): string {
  const secret = process.env.ORDER_ACCESS_SECRET;

  if (!secret || !secret.trim()) {
    throw new Error("ORDER_ACCESS_SECRET is not configured.");
  }

  return secret;
}

function signProof(idempotencyKey: string, exp: number): string {
  return createHmac("sha256", getCheckoutAccessSecret())
    .update(`checkout.${idempotencyKey}.${exp}`)
    .digest("base64url");
}

function signaturesMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);

  if (a.length !== b.length) {
    return false;
  }

  return timingSafeEqual(a, b);
}

function parseProofValue(raw: string): { exp: number; signature: string } | null {
  const separator = raw.indexOf(".");

  if (separator <= 0 || separator === raw.length - 1) {
    return null;
  }

  const expPart = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);

  if (!signature || expPart.includes(".")) {
    return null;
  }

  const exp = Number(expPart);

  if (!Number.isFinite(exp) || !Number.isInteger(exp) || exp <= 0) {
    return null;
  }

  return { exp, signature };
}

export async function issueCheckoutAccessProof(
  idempotencyKey: string,
): Promise<void> {
  const key = assertCheckoutIdempotencyKey(idempotencyKey);
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const signature = signProof(key, exp);
  const value = `${exp}.${signature}`;

  const cookieStore = await cookies();

  cookieStore.set(cookieNameForCheckout(key), value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TTL_SECONDS,
  });
}

export async function verifyCheckoutAccessProof(
  idempotencyKey: string,
): Promise<boolean> {
  let key: string;
  try {
    key = assertCheckoutIdempotencyKey(idempotencyKey);
  } catch {
    return false;
  }

  try {
    getCheckoutAccessSecret();

    const cookieStore = await cookies();
    const raw = cookieStore.get(cookieNameForCheckout(key))?.value;

    if (!raw) {
      return false;
    }

    const parsed = parseProofValue(raw);

    if (!parsed) {
      return false;
    }

    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return false;
    }

    const expected = signProof(key, parsed.exp);

    return signaturesMatch(parsed.signature, expected);
  } catch {
    return false;
  }
}

export async function clearCheckoutAccessProof(
  idempotencyKey: string,
): Promise<void> {
  let key: string;
  try {
    key = assertCheckoutIdempotencyKey(idempotencyKey);
  } catch {
    return;
  }

  const cookieStore = await cookies();

  cookieStore.set(cookieNameForCheckout(key), "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Authenticated owner matches checkouts.user_id, or guest presents a valid
 * session proof for this Checkout Identity.
 */
export async function authorizeCheckoutIdentityAccess(input: {
  checkoutUserId: string | null;
  authUserId: string | null;
  idempotencyKey: string;
}): Promise<boolean> {
  if (input.checkoutUserId) {
    return (
      typeof input.authUserId === "string"
      && input.authUserId === input.checkoutUserId
    );
  }

  // Guest checkout: UUID alone is insufficient — require issued proof cookie.
  return verifyCheckoutAccessProof(input.idempotencyKey);
}
