import "server-only";

import {
  createHash,
  createHmac,
} from "node:crypto";

const APPROVED_DEV_URL =
  "https://suvgbddhdayufulbrxou.supabase.co";

const ALLOWED_RPCS = new Set([
  "instagram_oauth_register_state",
  "instagram_oauth_consume_state",
  "instagram_oauth_connection_status",
  "instagram_oauth_claim_exchange",
  "instagram_oauth_mark_review_required",
  "instagram_oauth_store_claimed_credential",
]);

const CONNECTION_STATUSES = new Set([
  "not_connected",
  "connecting",
  "connected",
  "review_required",
]);

// Development database boundary.
function developmentConfig() {
  const url = process.env.SUPABASE_DEV_URL;
  const key = process.env.SUPABASE_DEV_SERVICE_ROLE_KEY;

  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    url?.replace(/\/$/, "") !== APPROVED_DEV_URL ||
    !key
  ) {
    throw new Error(
      "Instagram OAuth vault is not available."
    );
  }

  return {
    url: APPROVED_DEV_URL,
    key,
  };
}

// All mutating operations require both activation switches.
function vaultConfig() {
  if (
    process.env.INSTAGRAM_OAUTH_ENABLED !== "true" ||
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED !==
      "true"
  ) {
    throw new Error(
      "Instagram OAuth vault is disabled."
    );
  }

  return developmentConfig();
}

export function approvedInstagramUsername() {
  const username =
    process.env.META_UNIFIED_LOGIN_INSTAGRAM_USERNAME;

  if (
    typeof username !== "string" ||
    !/^[a-z0-9._]{1,30}$/.test(username)
  ) {
    throw new Error(
      "Approved Instagram username is not configured."
    );
  }

  return username;
}

export function assertInstagramOAuthVaultReady() {
  vaultConfig();
  approvedInstagramUsername();

  if (
    !process.env.COMMAND_CENTRE_SESSION_SECRET ||
    !/^[a-fA-F0-9]{64}$/.test(
      process.env.META_UNIFIED_LOGIN_TOKEN_ENCRYPTION_KEY ||
        ""
    )
  ) {
    throw new Error(
      "Instagram OAuth vault configuration is incomplete."
    );
  }
}

// Never send raw OAuth state or session credentials
// to the database.
function stateParameters(state, sessionToken) {
  const secret =
    process.env.COMMAND_CENTRE_SESSION_SECRET;

  if (
    !secret ||
    typeof state !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(state) ||
    typeof sessionToken !== "string" ||
    !sessionToken
  ) {
    throw new Error(
      "Invalid OAuth state parameters."
    );
  }

  return {
    p_state_hash: createHash("sha256")
      .update(state, "utf8")
      .digest("hex"),

    p_session_binding_hash: createHmac(
      "sha256",
      secret
    )
      .update(
        JSON.stringify([
          "imbondeiro-instagram-db-state-v1",
          sessionToken,
        ]),
        "utf8"
      )
      .digest("hex"),
  };
}

// Restricted server-side RPC access.
async function rpc(name, parameters) {
  if (!ALLOWED_RPCS.has(name)) {
    throw new Error("Unsupported OAuth vault operation.");
  }

  const statusOnly =
    name === "instagram_oauth_connection_status";

  const { url, key } = statusOnly
    ? developmentConfig()
    : vaultConfig();

  let diagnostic = "network_or_timeout";

  try {
    const response = await fetch(
      `${url}/rest/v1/rpc/${name}`,
      {
        method: statusOnly ? "GET" : "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: statusOnly
          ? undefined
          : JSON.stringify(parameters),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) {
      diagnostic = `http_${response.status}`;

      try {
        const failure = await response.json();
        const code = failure?.code;

        if (
          typeof code === "string" &&
          /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(code)
        ) {
          diagnostic += `_${code}`;
        }
      } catch {
        // Never expose the raw error body.
      }

      throw new Error();
    }

    diagnostic = "invalid_response";

    const result = await response.json();

    if (
      statusOnly
        ? !CONNECTION_STATUSES.has(result)
        : typeof result !== "boolean"
    ) {
      throw new Error();
    }

    return result;
  } catch {
    const error = new Error(
      "Instagram OAuth vault request failed."
    );

    error.vaultDiagnostic = diagnostic;
    throw error;
  }
}
// Read-only connection status.
export function getInstagramOAuthConnectionStatus() {
  return rpc(
    "instagram_oauth_connection_status"
  );
}

// Register the unique authentication state.
export function registerInstagramOAuthState(
  state,
  sessionToken
) {
  return rpc(
    "instagram_oauth_register_state",
    stateParameters(state, sessionToken)
  );
}

// Atomically consume authentication state.
export function consumeInstagramOAuthState(
  state,
  sessionToken
) {
  return rpc(
    "instagram_oauth_consume_state",
    stateParameters(state, sessionToken)
  );
}

// Obtain the exclusive token exchange reservation.
export function claimInstagramOAuthExchange(
  state,
  sessionToken
) {
  return rpc(
    "instagram_oauth_claim_exchange",
    stateParameters(state, sessionToken)
  );
}

// Preserve the reservation if manual review is required.
export function markInstagramOAuthReviewRequired(
  state,
  sessionToken
) {
  return rpc(
    "instagram_oauth_mark_review_required",
    stateParameters(state, sessionToken)
  );
}

// Store only an encrypted credential with a valid reservation.
export function storeEncryptedInstagramCredential({
  state,
  sessionToken,
  identity,
  encrypted,
  tokenExpiresAt = null,
}) {
  if (
    identity?.businessId !== "1623614661938605" ||
    identity?.instagramUsername !==
      approvedInstagramUsername() ||

    typeof identity?.instagramAccountId !== "string" ||
    !/^[0-9]{1,32}$/.test(
      identity.instagramAccountId
    ) ||

    encrypted?.encryption_key_version !== 1 ||

    typeof encrypted?.token_ciphertext !== "string" ||
    encrypted.token_ciphertext.length > 32768 ||
    !/^[A-Za-z0-9_-]+$/.test(
      encrypted.token_ciphertext
    ) ||

    typeof encrypted?.token_iv !== "string" ||
    !/^[A-Za-z0-9_-]{16}$/.test(
      encrypted.token_iv
    ) ||

    typeof encrypted?.token_auth_tag !== "string" ||
    !/^[A-Za-z0-9_-]{22}$/.test(
      encrypted.token_auth_tag
    ) ||

    (
      tokenExpiresAt !== null &&
      (
        typeof tokenExpiresAt !== "string" ||
        !Number.isFinite(Date.parse(tokenExpiresAt)) ||
        Date.parse(tokenExpiresAt) <= Date.now()
      )
    )
  ) {
    throw new Error(
      "Invalid encrypted Instagram credential."
    );
  }

  return rpc(
    "instagram_oauth_store_claimed_credential",
    {
      ...stateParameters(state, sessionToken),

      p_business_id:
        identity.businessId,

      p_instagram_account_id:
        identity.instagramAccountId,

      p_instagram_username:
        identity.instagramUsername,

      p_token_ciphertext:
        encrypted.token_ciphertext,

      p_token_iv:
        encrypted.token_iv,

      p_token_auth_tag:
        encrypted.token_auth_tag,

      p_encryption_key_version: 1,

      p_token_expires_at:
        tokenExpiresAt,
    }
  );
}
