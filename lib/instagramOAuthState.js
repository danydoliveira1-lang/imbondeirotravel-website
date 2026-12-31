import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const INSTAGRAM_OAUTH_STATE_COOKIE =
  "__Secure-imb_instagram_oauth_state";

const TTL_SECONDS = 300;

export const INSTAGRAM_OAUTH_STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/api/admin/instagram-oauth/",
  maxAge: TTL_SECONDS,
};

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

function hash(value) {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

function sign(payload, sessionToken, secret) {
  return createHmac("sha256", secret)
    .update(
      JSON.stringify([
        "imbondeiro-instagram-oauth-state-v1",
        sessionToken,
        payload,
      ]),
      "utf8"
    )
    .digest("hex");
}

function equalHash(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    !HASH_PATTERN.test(a) ||
    !HASH_PATTERN.test(b)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(a, "hex"),
    Buffer.from(b, "hex")
  );
}

export function createInstagramOAuthState(
  sessionToken
) {
  const secret =
    process.env.COMMAND_CENTRE_SESSION_SECRET;

  if (
    !secret ||
    typeof sessionToken !== "string" ||
    !sessionToken
  ) {
    throw new Error(
      "Instagram OAuth state is not configured."
    );
  }

  const state = randomBytes(32).toString("base64url");

  const expiresAt =
    Date.now() + TTL_SECONDS * 1000;

  const payload =
    `v1.${expiresAt}.${hash(state)}`;

  const signature = sign(
    payload,
    sessionToken,
    secret
  );

  return {
    state,
    cookieValue: `${payload}.${signature}`,
  };
}

export function verifyInstagramOAuthState({
  state,
  cookieValue,
  sessionToken,
}) {
  const secret =
    process.env.COMMAND_CENTRE_SESSION_SECRET;

  if (
    !secret ||
    typeof sessionToken !== "string" ||
    !sessionToken ||
    typeof state !== "string" ||
    !STATE_PATTERN.test(state) ||
    typeof cookieValue !== "string" ||
    cookieValue.length > 256
  ) {
    return false;
  }

  const parts = cookieValue.split(".");

  if (parts.length !== 4) return false;

  const [version, expires, stateHash, signature] =
    parts;

  if (
    version !== "v1" ||
    !/^\d{13}$/.test(expires) ||
    !HASH_PATTERN.test(stateHash) ||
    !HASH_PATTERN.test(signature)
  ) {
    return false;
  }

  const expiresAt = Number(expires);

  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now()
  ) {
    return false;
  }

  const payload =
    `v1.${expires}.${stateHash}`;

  const expectedSignature = sign(
    payload,
    sessionToken,
    secret
  );

  return (
    equalHash(signature, expectedSignature) &&
    equalHash(stateHash, hash(state))
  );
}
