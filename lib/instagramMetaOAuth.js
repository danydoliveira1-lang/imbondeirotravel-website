import "server-only";

import https from "node:https";
import { createHmac } from "node:crypto";

import {
  approvedInstagramUsername,
  assertInstagramOAuthVaultReady,
} from "./instagramOAuthVault";

const GRAPH_URL = "https://graph.facebook.com/v27.0";

const APP_ID = "1503264691192156";
const CONFIG_ID = "1755328819348081";
const BUSINESS_ID = "1623614661938605";

const REDIRECT_URI =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app/api/admin/instagram-oauth/callback/";

const MAX_META_RESPONSE_BYTES = 128 * 1024;

const REQUIRED_SCOPES = [
  "instagram_basic",
  "instagram_manage_messages",
];

const ALLOWED_SCOPES = new Set([
  ...REQUIRED_SCOPES,
  "public_profile",
]);

function metaConfig() {
  assertInstagramOAuthVaultReady();

  const appSecret =
    process.env.META_UNIFIED_LOGIN_APP_SECRET;

  const username = approvedInstagramUsername();

  if (
    process.env.META_UNIFIED_LOGIN_APP_ID !== APP_ID ||
    process.env.META_UNIFIED_LOGIN_CONFIG_ID !== CONFIG_ID ||
    !appSecret ||
    username !== "imbondeirotravel"
  ) {
    throw new Error(
      "Invalid Instagram OAuth configuration."
    );
  }

  return { appSecret, username };
}

// Server-only HTTPS transport.
// Do not log request URLs, headers or response bodies.
async function getMetaJson(path, params, accessToken = null) {
  const stages = {
    "/oauth/access_token": "code_exchange",
    "/debug_token": "token_inspection",
    "/me": "business_verification",
    "/me/assigned_instagram_accounts": "instagram_account_lookup",
  };

  const metaStage = stages[path] || "meta_request";
  let diagnostic = "network_or_timeout";

  function safeCode(value) {
    return Number.isSafeInteger(value) &&
      value >= 0 && value <= 999999999
      ? String(value)
      : null;
  }

  try {
    const url = new URL(GRAPH_URL + path);
    url.search = new URLSearchParams(params).toString();

    const headers = {
      Accept: "application/json",
      "Accept-Encoding": "identity",
      "Cache-Control": "no-store",
    };

    if (accessToken !== null) {
      headers.Authorization = "Bearer " + accessToken;
    }

    return await new Promise((resolve, reject) => {
      const request = https.get(
        url,
        {
          headers,
          signal: AbortSignal.timeout(10000),
        },
        async (response) => {
          try {
            const status = response.statusCode;

            const validStatus =
              Number.isInteger(status) &&
              status >= 100 &&
              status <= 599;

            const ok =
              validStatus &&
              status >= 200 &&
              status < 300;

            diagnostic = validStatus
              ? `http_${status}`
              : "invalid_response";

            const chunks = [];
            let bytes = 0;

            for await (const chunk of response) {
              bytes += chunk.length;

              if (bytes > MAX_META_RESPONSE_BYTES) {
                diagnostic = "response_too_large";
                throw new Error();
              }

              chunks.push(chunk);
            }

            let result;

            try {
              result = JSON.parse(
                Buffer.concat(chunks).toString("utf8")
              );
            } catch {
              if (ok) diagnostic = "invalid_json";
              throw new Error();
            }

            if (!ok || result?.error) {
              const code = safeCode(
                result?.error?.code
              );

              const subcode = safeCode(
                result?.error?.error_subcode
              );

              if (validStatus && code !== null) {
                diagnostic += `_meta_${code}`;

                if (subcode !== null) {
                  diagnostic += `_sub_${subcode}`;
                }
              }

              throw new Error();
            }

            if (
              !result ||
              typeof result !== "object" ||
              Array.isArray(result)
            ) {
              diagnostic = "invalid_response";
              throw new Error();
            }

            resolve(result);
          } catch {
            response.destroy();
            reject(new Error());
          }
        }
      );

      request.on(
        "error",
        () => reject(new Error())
      );
    });
  } catch {
    const error = new Error(
      "Instagram Meta API request failed."
    );

    error.metaStage = metaStage;
    error.metaDiagnostic = diagnostic;

    throw error;
  }
}

// Validate the actual token before encryption or storage.
async function verifyGrantedToken(
  accessToken,
  appSecret
) {
  const inspected = await getMetaJson(
    "/debug_token",
    { input_token: accessToken },
    APP_ID + "|" + appSecret
  );

  const data = inspected.data;

  if (
    !data ||
    data.error ||
    data.is_valid !== true ||
    data.app_id !== APP_ID ||
    !Array.isArray(data.scopes) ||
    !REQUIRED_SCOPES.every(
      (scope) => data.scopes.includes(scope)
    ) ||
    !data.scopes.every(
      (scope) => ALLOWED_SCOPES.has(scope)
    )
  ) {
    throw new Error(
      "Instagram token permissions not approved."
    );
  }

  if (
    data.expires_at === undefined ||
    data.expires_at === 0
  ) {
    return null;
  }

  if (
    !Number.isSafeInteger(data.expires_at) ||
    data.expires_at <= Math.floor(Date.now() / 1000)
  ) {
    throw new Error(
      "Invalid Instagram token expiry."
    );
  }

  const expiry = new Date(data.expires_at * 1000);

  if (!Number.isFinite(expiry.getTime())) {
    throw new Error(
      "Invalid Instagram token expiry."
    );
  }

  return expiry.toISOString();
}

export async function exchangeInstagramAuthorizationCode(
  code
) {
  const { appSecret, username } = metaConfig();

  if (
    typeof code !== "string" ||
    !/^[\x21-\x7e]{1,8192}$/.test(code)
  ) {
    throw new Error(
      "Invalid Instagram authorisation code."
    );
  }

  const token = await getMetaJson(
    "/oauth/access_token",
    {
      client_id: APP_ID,
      client_secret: appSecret,
      redirect_uri: REDIRECT_URI,
      code,
    }
  );

  const accessToken = token.access_token;

  if (
    typeof accessToken !== "string" ||
    !/^[\x21-\x7e]{1,16384}$/.test(accessToken) ||
    (
      token.token_type !== undefined &&
      (
        typeof token.token_type !== "string" ||
        token.token_type.toLowerCase() !== "bearer"
      )
    )
  ) {
    throw new Error(
      "Invalid Instagram token response."
    );
  }

  let tokenExpiresAt = null;

  if (
    token.expires_in !== undefined &&
    token.expires_in !== 0
  ) {
    if (
      !Number.isSafeInteger(token.expires_in) ||
      token.expires_in <= 0
    ) {
      throw new Error(
        "Invalid Instagram token expiry."
      );
    }

    const expiry = new Date(
      Date.now() + token.expires_in * 1000
    );

    if (!Number.isFinite(expiry.getTime())) {
      throw new Error(
        "Invalid Instagram token expiry."
      );
    }

    tokenExpiresAt = expiry.toISOString();
  }

  const inspectedExpiry = await verifyGrantedToken(
    accessToken,
    appSecret
  );

  if (
    inspectedExpiry &&
    (
      !tokenExpiresAt ||
      Date.parse(inspectedExpiry) <
        Date.parse(tokenExpiresAt)
    )
  ) {
    tokenExpiresAt = inspectedExpiry;
  }

  const proof = createHmac("sha256", appSecret)
    .update(accessToken, "utf8")
    .digest("hex");

  const business = await getMetaJson(
    "/me",
    {
      fields: "client_business_id",
      appsecret_proof: proof,
    },
    accessToken
  );

  if (business.client_business_id !== BUSINESS_ID) {
    throw new Error(
      "Unapproved Instagram business portfolio."
    );
  }

  const accounts = await getMetaJson(
    "/me/assigned_instagram_accounts",
    {
      fields: "id,username",
      limit: "25",
      appsecret_proof: proof,
    },
    accessToken
  );

  if (
    !Array.isArray(accounts.data) ||
    accounts.data.length !== 1 ||
    accounts.paging?.next
  ) {
    throw new Error(
      "Exactly one Instagram account is required."
    );
  }

  const account = accounts.data[0];

  if (
    typeof account?.id !== "string" ||
    !/^[0-9]{1,32}$/.test(account.id) ||
    typeof account.username !== "string" ||
    account.username.toLowerCase() !== username
  ) {
    throw new Error(
      "Unapproved Instagram account."
    );
  }

  return {
    accessToken,
    identity: {
      businessId: BUSINESS_ID,
      instagramAccountId: account.id,
      instagramUsername: username,
    },
    tokenExpiresAt,
  };
}
