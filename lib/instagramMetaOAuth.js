import "server-only";
import { createHmac } from "node:crypto";

import {
  approvedInstagramUsername,
  assertInstagramOAuthVaultReady,
} from "./instagramOAuthVault";

const GRAPH_URL =
  "https://graph.facebook.com/v27.0";

const APP_ID = "1503264691192156";
const CONFIG_ID = "1755328819348081";
const BUSINESS_ID = "1623614661938605";

const REDIRECT_URI =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app/api/admin/instagram-oauth/callback/";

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

async function getMetaJson(
  path,
  params,
  accessToken = null
) {
  try {
    const url = new URL(GRAPH_URL + path);

    url.search =
      new URLSearchParams(params).toString();

    const headers = {
      Accept: "application/json",
    };

    if (accessToken !== null) {
      headers.Authorization =
        "Bearer " + accessToken;
    }

    const response = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) throw new Error();

    const result = await response.json();

    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result) ||
      result.error
    ) {
      throw new Error();
    }

    return result;
  } catch {
    throw new Error(
      "Instagram Meta API request failed."
    );
  }
}

export async function
exchangeInstagramAuthorizationCode(code) {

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

  const proof = createHmac(
    "sha256",
    appSecret
  )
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

  if (
    business.client_business_id !== BUSINESS_ID
  ) {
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
