import { createPublicKey, verify, type KeyObject } from "crypto";

import { assertBogServerOnly, resolveBogEndpoints, type BogEnvironment } from "./config";
import { providerFailure } from "./http";

// Working assumption for this helper. The payments callback page does not
// state that Callback-Signature is Base64.
const SIGNATURE_BASE64 =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

// Each BOG environment publishes its own callback signing key.
// https://api.bog.ge/docs/payments/standard-process/callback
// https://api.bog.ge/docs/en/sandbox/payments/standard-process/callback
const CALLBACK_PUBLIC_KEYS: Record<BogEnvironment, string> = {
  production: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu4RUyAw3+CdkS3ZNILQh
zHI9Hemo+vKB9U2BSabppkKjzjjkf+0Sm76hSMiu/HFtYhqWOESryoCDJoqffY0Q
1VNt25aTxbj068QNUtnxQ7KQVLA+pG0smf+EBWlS1vBEAFbIas9d8c9b9sSEkTrr
TYQ90WIM8bGB6S/KLVoT1a7SnzabjoLc5Qf/SLDG5fu8dH8zckyeYKdRKSBJKvhx
tcBuHV4f7qsynQT+f2UYbESX/TLHwT5qFWZDHZ0YUOUIvb8n7JujVSGZO9/+ll/g
4ZIWhC1MlJgPObDwRkRd8NFOopgxMcMsDIZIoLbWKhHVq67hdbwpAq9K9WMmEhPn
PwIDAQAB
-----END PUBLIC KEY-----`,
  sandbox: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqczfAuhtxw2iF68kS0Hy
bGSv0ZlDAjsXh6VC8avDl3Vxa9qCn6Pzl37Tl2Z21WodiISLeXdhCtOMTeLNUBeb
CYD31y2/MwnhLYqlCk2bOh29fyPc1iT5Eu/k/1IaNRrK9/UVZaTkhOMeEm+aL4y8
5XsE4UjqftEmwrAdbO2G4cCpuoMC9ZXG9gAdr2BFN6i2Vt9eCen5Poj7E1ik7s8T
GyzploVV0NflhwBGeWnvQANUQGr87gsP5k2JG1z5EwnMybJQ7i3XT726rJMaV6QW
sY5hP72Mtv1I1zL2d9FXm9FWOzbpcXCyxuEBXvqqOHzogri8C7KRRYKyk97Ri7D6
8wIDAQAB
-----END PUBLIC KEY-----`,
};

export function getBogCallbackPublicKey(): string {
  return CALLBACK_PUBLIC_KEYS[resolveBogEndpoints().environment];
}

function rejectSignature(): never {
  throw providerFailure("malformed", "BOG callback signature is invalid.");
}

function decodeBase64Signature(signature: string): Buffer {
  const trimmed = signature?.trim() ?? "";

  if (!trimmed || !SIGNATURE_BASE64.test(trimmed)) {
    rejectSignature();
  }

  const decoded = Buffer.from(trimmed, "base64");

  if (decoded.length === 0) {
    rejectSignature();
  }

  return decoded;
}

function rawBodyBytes(rawBody: Buffer | Uint8Array): Buffer {
  if (Buffer.isBuffer(rawBody)) {
    return rawBody;
  }

  if (rawBody instanceof Uint8Array) {
    return Buffer.from(rawBody);
  }

  rejectSignature();
}

export function verifyBogCallbackSignature(
  rawBody: Buffer | Uint8Array,
  signature: string,
  publicKeyPem?: string,
): void {
  assertBogServerOnly();

  const body = rawBodyBytes(rawBody);
  const signatureBytes = decodeBase64Signature(signature);
  const keyPem = (publicKeyPem ?? getBogCallbackPublicKey()).trim();

  if (!keyPem) {
    throw providerFailure(
      "configuration",
      "BOG callback public key is invalid.",
    );
  }

  let key: KeyObject;

  try {
    key = createPublicKey(keyPem);
  } catch (cause) {
    throw providerFailure(
      "configuration",
      "BOG callback public key is invalid.",
      undefined,
      cause,
    );
  }

  let valid = false;

  try {
    valid = verify("RSA-SHA256", body, key, signatureBytes);
  } catch {
    rejectSignature();
  }

  if (!valid) {
    rejectSignature();
  }
}
