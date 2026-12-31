import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const KEY_VERSION = 1;
const MAX_TOKEN_BYTES = 16384;

function getEncryptionKey() {
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map"
  ) {
    throw new Error(
      "Instagram token encryption is restricted to Development."
    );
  }

  const key =
    process.env.META_UNIFIED_LOGIN_TOKEN_ENCRYPTION_KEY;

  if (
    typeof key !== "string" ||
    !/^[a-fA-F0-9]{64}$/.test(key)
  ) {
    throw new Error(
      "Instagram token encryption key is not configured."
    );
  }

  return Buffer.from(key, "hex");
}

function accountData(identity) {
  const {
    businessId,
    instagramAccountId,
    instagramUsername,
  } = identity || {};

  if (
    businessId !== "1623614661938605" ||
    typeof instagramAccountId !== "string" ||
    !/^[0-9]{1,32}$/.test(instagramAccountId) ||
    typeof instagramUsername !== "string" ||
    !/^[a-z0-9._]{1,30}$/.test(instagramUsername)
  ) {
    throw new Error(
      "Invalid Instagram credential identity."
    );
  }

  return Buffer.from(
    JSON.stringify([
      "imbondeiro-instagram-token",
      "development",
      KEY_VERSION,
      "1503264691192156",
      "1755328819348081",
      businessId,
      instagramAccountId,
      instagramUsername,
    ]),
    "utf8"
  );
}

function validToken(value) {
  return (
    typeof value === "string" &&
    /^[\x21-\x7e]+$/.test(value) &&
    value.length <= MAX_TOKEN_BYTES
  );
}

function decode(value, minBytes, maxBytes) {
  if (
    typeof value !== "string" ||
    value.length > 32768 ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new Error("Invalid encrypted credential.");
  }

  const bytes = Buffer.from(value, "base64url");

  if (
    bytes.length < minBytes ||
    bytes.length > maxBytes ||
    bytes.toString("base64url") !== value
  ) {
    throw new Error("Invalid encrypted credential.");
  }

  return bytes;
}

export function encryptInstagramAccessToken(
  accessToken,
  identity
) {
  if (!validToken(accessToken)) {
    throw new Error("Invalid Instagram access token.");
  }

  const aad = accountData(identity);
  const key = getEncryptionKey();

  try {
    const iv = randomBytes(12);

    const cipher = createCipheriv(
      "aes-256-gcm",
      key,
      iv,
      { authTagLength: 16 }
    );

    cipher.setAAD(aad);

    const ciphertext = Buffer.concat([
      cipher.update(accessToken, "utf8"),
      cipher.final(),
    ]);

    return {
      token_ciphertext:
        ciphertext.toString("base64url"),
      token_iv: iv.toString("base64url"),
      token_auth_tag:
        cipher.getAuthTag().toString("base64url"),
      encryption_key_version: KEY_VERSION,
    };
  } finally {
    key.fill(0);
  }
}

export function decryptInstagramAccessToken(
  encrypted,
  identity
) {
  if (
    !encrypted ||
    encrypted.encryption_key_version !== KEY_VERSION
  ) {
    throw new Error(
      "Unsupported credential key version."
    );
  }

  const aad = accountData(identity);
  const key = getEncryptionKey();

  try {
    const iv = decode(
      encrypted.token_iv,
      12,
      12
    );

    const tag = decode(
      encrypted.token_auth_tag,
      16,
      16
    );

    const ciphertext = decode(
      encrypted.token_ciphertext,
      1,
      MAX_TOKEN_BYTES
    );

    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      iv,
      { authTagLength: 16 }
    );

    decipher.setAAD(aad);
    decipher.setAuthTag(tag);

    const accessToken = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");

    if (!validToken(accessToken)) {
      throw new Error("Invalid credential.");
    }

    return accessToken;
  } catch {
    throw new Error(
      "Unable to decrypt Instagram access token."
    );
  } finally {
    key.fill(0);
  }
}
