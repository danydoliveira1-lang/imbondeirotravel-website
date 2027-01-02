import "server-only";
import https from "node:https";
import { createHmac } from "node:crypto";
import { encryptInstagramAccessToken } from "./instagramTokenCrypto";

// Phase 6.3I.8E.9B — validation/encryption only.
// No HTTP route, database access, token exchange or provisioning RPC.
const APP_ID = "1503264691192156";
const CONFIG_ID = "1755328819348081";
const BUSINESS_ID = "1623614661938605";
const ACCOUNT_ID = "17841407065870803";
const USERNAME = "imbondeirotravel";

const DEV_URL =
  "https://suvgbddhdayufulbrxou.supabase.co";

const GRAPH_URL =
  "https://graph.facebook.com/v27.0";

const MAX_RESPONSE_BYTES = 128 * 1024;

const REQUIRED_SCOPES = [
  "instagram_basic",
  "instagram_manage_messages",
];

const ALLOWED_SCOPES = new Set([
  ...REQUIRED_SCOPES,
  "public_profile",
]);

// Never include sensitive information in errors.
function failure(stage) {
  const error = new Error(
    "Instagram native credential validation failed."
  );

  error.stage = stage;
  return error;
}

function configuration() {
  // Development Preview only.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    process.env.SUPABASE_DEV_URL?.replace(
      /\/$/,
      ""
    ) !== DEV_URL
  ) {
    throw failure("development_restriction");
  }

  // Disabled by default.
  if (
    process.env.INSTAGRAM_NATIVE_TOKEN_PROVISIONING_ENABLED !==
    "true"
  ) {
    throw failure("native_provisioning_disabled");
  }

  // Never run alongside the separate OAuth flow.
  if (
    process.env.INSTAGRAM_OAUTH_ENABLED === "true" ||
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED ===
      "true"
  ) {
    throw failure("oauth_must_remain_disabled");
  }

  const appSecret =
    process.env.META_UNIFIED_LOGIN_APP_SECRET;

  if (
    process.env.META_UNIFIED_LOGIN_APP_ID !== APP_ID ||
    process.env.META_UNIFIED_LOGIN_CONFIG_ID !== CONFIG_ID ||
    process.env.META_UNIFIED_LOGIN_INSTAGRAM_USERNAME !==
      USERNAME ||
    !/^[\x21-\x7e]{1,1024}$/.test(appSecret || "") ||
    !/^[a-fA-F0-9]{64}$/.test(
      process.env.META_UNIFIED_LOGIN_TOKEN_ENCRYPTION_KEY ||
        ""
    )
  ) {
    throw failure("configuration");
  }

  return appSecret;
}

async function getMetaJson(
  path,
  parameters,
  bearer,
  stage
) {
  try {
    const url = new URL(GRAPH_URL + path);

    url.search = new URLSearchParams(
      parameters
    ).toString();

    return await new Promise((resolve, reject) => {
      const request = https.get(
        url,
        {
          headers: {
            Accept: "application/json",
            "Accept-Encoding": "identity",
            "Cache-Control": "no-store",
            Authorization: "Bearer " + bearer,
          },
          signal: AbortSignal.timeout(10000),
        },
        async (response) => {
          try {
            const status = response.statusCode;

            if (
              !Number.isInteger(status) ||
              status < 200 ||
              status >= 300
            ) {
              throw new Error();
            }

            let size = 0;
            const chunks = [];

            for await (const chunk of response) {
              const bytes = Buffer.isBuffer(chunk)
                ? chunk
                : Buffer.from(chunk);

              size += bytes.length;

              if (size > MAX_RESPONSE_BYTES) {
                throw new Error();
              }

              chunks.push(bytes);
            }

            const result = JSON.parse(
              Buffer.concat(chunks).toString("utf8")
            );

            if (
              !result ||
              typeof result !== "object" ||
              Array.isArray(result) ||
              result.error
            ) {
              throw new Error();
            }

            resolve(result);
          } catch {
            response.destroy();
            reject(new Error());
          }
        }
      );

      request.on("error", () => reject(new Error()));
    });
  } catch {
    throw failure(stage);
  }
}

function inspectToken(data) {
  // Validate the Meta application and token identity.
  if (
    !data ||
    data.error ||
    data.is_valid !== true ||
    data.app_id !== APP_ID ||
    data.type !== "SYSTEM_USER"
  ) {
    throw failure("token_identity");
  }

  // Require approved permissions only.
  if (
    !Array.isArray(data.scopes) ||
    !REQUIRED_SCOPES.every(
      (scope) => data.scopes.includes(scope)
    ) ||
    !data.scopes.every(
      (scope) => ALLOWED_SCOPES.has(scope)
    )
  ) {
    throw failure("token_permissions");
  }

  // Reject explicit permissions for unapproved assets.
  // The account lookup below remains mandatory.
  if (data.granular_scopes !== undefined) {
    if (
      !Array.isArray(data.granular_scopes) ||
      !data.granular_scopes.every(
        (grant) =>
          grant &&
          ALLOWED_SCOPES.has(grant.scope) &&
          data.scopes.includes(grant.scope) &&
          (
            grant.target_ids === undefined ||
            (
              Array.isArray(grant.target_ids) &&
              grant.target_ids.every(
                (id) => id === ACCOUNT_ID
              )
            )
          )
      )
    ) {
      throw failure("granular_permissions");
    }
  }

  // Zero represents a non-expiring credential.
  const limits = [data.expires_at];

  if (data.data_access_expires_at !== undefined) {
    limits.push(data.data_access_expires_at);
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    limits.some(
      (value) =>
        !Number.isSafeInteger(value) ||
        value < 0 ||
        (value !== 0 && value <= now)
    )
  ) {
    throw failure("token_expiry");
  }

  const finiteLimits = limits.filter(
    (value) => value > 0
  );

  if (!finiteLimits.length) {
    return null;
  }

  const expiry = new Date(
    Math.min(...finiteLimits) * 1000
  );

  if (!Number.isFinite(expiry.getTime())) {
    throw failure("token_expiry");
  }

  return expiry.toISOString();
}

// Server-internal use only.
// Never return this result to a browser or log it.
// Database storage requires separate authorisation.

export async function validateAndEncryptInstagramNativeToken(
  accessToken
) {
  const appSecret = configuration();

  if (
    typeof accessToken !== "string" ||
    !/^[\x21-\x7e]{1,16384}$/.test(accessToken)
  ) {
    throw failure("invalid_token_input");
  }

  // Inspect the native Meta test token.
  const inspected = await getMetaJson(
    "/debug_token",
    {
      input_token: accessToken,
    },
    APP_ID + "|" + appSecret,
    "token_inspection"
  );

  const tokenExpiresAt = inspectToken(
    inspected.data
  );

  const proof = createHmac("sha256", appSecret)
    .update(accessToken, "utf8")
    .digest("hex");

  // Verify the approved business portfolio.
  const business = await getMetaJson(
    "/me",
    {
      fields: "client_business_id",
      appsecret_proof: proof,
    },
    accessToken,
    "business_verification"
  );

  if (business.client_business_id !== BUSINESS_ID) {
    throw failure("business_identity");
  }

  // Verify the assigned Instagram account.
  const accounts = await getMetaJson(
    "/me/assigned_instagram_accounts",
    {
      fields: "id,username",
      limit: "25",
      appsecret_proof: proof,
    },
    accessToken,
    "account_lookup"
  );

  // Accept exactly one Instagram account.
  if (
    !Array.isArray(accounts.data) ||
    accounts.data.length !== 1 ||
    accounts.paging?.next
  ) {
    throw failure("account_count");
  }

  const account = accounts.data[0];

  if (
    account?.id !== ACCOUNT_ID ||
    account?.username !== USERNAME
  ) {
    throw failure("account_identity");
  }

  const identity = {
    businessId: BUSINESS_ID,
    instagramAccountId: ACCOUNT_ID,
    instagramUsername: USERNAME,
  };

  // Recheck configuration before encryption.
  if (configuration() !== appSecret) {
    throw failure("configuration_changed");
  }

  if (
    tokenExpiresAt !== null &&
    Date.parse(tokenExpiresAt) <= Date.now()
  ) {
    throw failure("token_expiry");
  }

  // Encrypt using the existing AES-256-GCM helper.
  try {
    return {
      identity,
      encrypted: encryptInstagramAccessToken(
        accessToken,
        identity
      ),
      tokenExpiresAt,
    };
  } catch {
    throw failure("encryption");
  }
}
