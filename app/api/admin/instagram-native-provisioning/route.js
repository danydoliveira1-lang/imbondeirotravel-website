import "server-only";
import { NextResponse } from "next/server";

import {
  getAuthenticatedAdminEmail,
} from "../../../../lib/commandCentreAuth";

import {
  getInstagramOAuthConnectionStatus,
} from "../../../../lib/instagramOAuthVault";

import {
  validateAndEncryptInstagramNativeToken,
} from "../../../../lib/instagramNativeProvisioning";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

const HOST = new URL(ORIGIN).host;

const DEV_URL =
  "https://suvgbddhdayufulbrxou.supabase.co";

const BRANCH =
  "feature/africa-middle-east-map";

const MAX_BODY_BYTES = 20 * 1024;

const SAFE_VALIDATION_STAGES = new Set([
  "development_restriction",
  "native_provisioning_disabled",
  "oauth_must_remain_disabled",
  "configuration",
  "configuration_changed",
  "invalid_token_input",
  "token_inspection",
  "token_identity",
  "token_permissions",
  "granular_permissions",
  "token_expiry",
  "business_verification",
  "business_identity",
  "account_lookup",
  "account_count",
  "account_identity",
  "encryption",
]);

function respond(body, status) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function approvedDevelopment(request) {
  return (
    process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === BRANCH &&
    process.env.SUPABASE_DEV_URL?.replace(
      /\/$/,
      ""
    ) === DEV_URL &&
    new URL(request.url).origin === ORIGIN &&
    request.headers.get("host") === HOST
  );
}

function provisioningEnabled() {
  return (
    process.env.INSTAGRAM_NATIVE_TOKEN_PROVISIONING_ENABLED ===
      "true" &&
    process.env.INSTAGRAM_OAUTH_ENABLED !== "true" &&
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED !==
      "true"
  );
}

async function adminEmail() {
  try {
    return await getAuthenticatedAdminEmail();
  } catch {
    return null;
  }
}

class InputError extends Error {
  constructor(status) {
    super("Invalid credential request.");
    this.status = status;
  }
}

// Read only a bounded JSON request.
// Never log or echo credential information.

async function readAccessToken(request) {
  if (
    request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase() !== "application/json"
  ) {
    throw new InputError(415);
  }

  const encoding =
    request.headers.get("content-encoding");

  if (
    encoding &&
    encoding.toLowerCase() !== "identity"
  ) {
    throw new InputError(415);
  }

  const length =
    request.headers.get("content-length");

  if (
    length !== null &&
    !/^[0-9]+$/.test(length)
  ) {
    throw new InputError(400);
  }

  if (
    length !== null &&
    Number(length) > MAX_BODY_BYTES
  ) {
    throw new InputError(413);
  }

  if (!request.body) {
    throw new InputError(400);
  }

  const reader = request.body.getReader();
  const chunks = [];

  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new InputError(413);
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  const data = JSON.parse(
    new TextDecoder("utf-8", {
      fatal: true,
    }).decode(Buffer.concat(chunks))
  );

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    typeof data.accessToken !== "string" ||
    !/^[\x21-\x7e]{1,16384}$/.test(
      data.accessToken
    )
  ) {
    throw new InputError(400);
  }

  return data.accessToken;
}

// Use only the insert-only database function
// installed during Phase 6.3I.8E.9A.
// No direct table access, upsert or automatic retry.

async function storeVerifiedCredential(result, key) {
  const {
    identity,
    encrypted,
    tokenExpiresAt,
  } = result;

  if (
    identity?.businessId !==
      "1623614661938605" ||
    identity?.instagramAccountId !==
      "17841407065870803" ||
    identity?.instagramUsername !==
      "imbondeirotravel" ||
    encrypted?.encryption_key_version !== 1 ||
    typeof encrypted.token_ciphertext !== "string" ||
    !/^[A-Za-z0-9_-]{1,32768}$/.test(
      encrypted.token_ciphertext
    ) ||
    typeof encrypted.token_iv !== "string" ||
    !/^[A-Za-z0-9_-]{16}$/.test(
      encrypted.token_iv
    ) ||
    typeof encrypted.token_auth_tag !== "string" ||
    !/^[A-Za-z0-9_-]{22}$/.test(
      encrypted.token_auth_tag
    ) ||
    (
      tokenExpiresAt !== null &&
      (
        typeof tokenExpiresAt !== "string" ||
        !Number.isFinite(
          Date.parse(tokenExpiresAt)
        ) ||
        Date.parse(tokenExpiresAt) <= Date.now()
      )
    )
  ) {
    throw new Error(
      "Invalid encrypted credential."
    );
  }

  const response = await fetch(
    DEV_URL +
      "/rest/v1/rpc/instagram_oauth_provision_verified_credential",
    {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        p_business_id: identity.businessId,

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

        p_token_expires_at: tokenExpiresAt,
      }),

      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    }
  );

  if (!response.ok) {
    throw new Error(
      "Credential storage not confirmed."
    );
  }

  const stored = await response.json();

  if (typeof stored !== "boolean") {
    throw new Error(
      "Credential storage not confirmed."
    );
  }

  return stored;
}

export async function POST(request) {
  // Approved Development Preview only.

  if (!approvedDevelopment(request)) {
    return respond(
      { error: "Not available." },
      404
    );
  }

  // Require an authenticated administrator.

  const actor = await adminEmail();

  if (!actor) {
    return respond(
      { error: "Unauthorised" },
      401
    );
  }

  // Reject missing and cross-origin requests.

  if (
    request.headers.get("origin") !== ORIGIN
  ) {
    return respond(
      { error: "Invalid request origin." },
      403
    );
  }

  // Disabled by default.
  // Never run alongside the OAuth flow.

  if (!provisioningEnabled()) {
    return respond(
      {
        error:
          "Instagram native token provisioning is disabled.",
        native_provisioning_enabled: false,
        credential_processed: false,
        database_writes: 0,
      },
      403
    );
  }

  const key =
    process.env.SUPABASE_DEV_SERVICE_ROLE_KEY;

  if (!key) {
    return respond(
      {
        error:
          "Native provisioning configuration unavailable.",
      },
      503
    );
  }

  // Require the existing review reservation.

  try {
    if (
      await getInstagramOAuthConnectionStatus() !==
      "review_required"
    ) {
      return respond(
        {
          error:
            "Connection status does not permit provisioning.",
        },
        409
      );
    }
  } catch {
    return respond(
      {
        error: "Connection status unavailable.",
      },
      503
    );
  }

  // Read the submitted credential.

  let accessToken;

  try {
    accessToken =
      await readAccessToken(request);
  } catch (error) {
    return respond(
      {
        error: "Invalid credential request.",
      },
      error instanceof InputError
        ? error.status
        : 400
    );
  }

  // Validate and encrypt entirely server-side.

  let result;

  try {
    result =
      await validateAndEncryptInstagramNativeToken(
        accessToken
      );
  } catch (error) {
    const stage =
      SAFE_VALIDATION_STAGES.has(error?.stage)
        ? error.stage
        : "validation";

    return respond(
      {
        error:
          "Native credential validation failed.",
        stage,
      },
      422
    );
  } finally {
    accessToken = undefined;
  }

  // Recheck environment and administrator
  // before entering the storage operation.

  if (
    !approvedDevelopment(request) ||
    !provisioningEnabled() ||
    await adminEmail() !== actor ||
    process.env.SUPABASE_DEV_SERVICE_ROLE_KEY !==
      key
  ) {
    return respond(
      {
        error:
          "Provisioning is no longer available.",
      },
      403
    );
  }

  try {
    if (
      await getInstagramOAuthConnectionStatus() !==
      "review_required"
    ) {
      return respond(
        {
          error:
            "Connection status changed. Refresh before retrying.",
        },
        409
      );
    }
  } catch {
    return respond(
      {
        error: "Connection status unavailable.",
      },
      503
    );
  }

  // Store only the encrypted credential.
  // The database function enforces insert-only protection.

  try {
    const stored =
      await storeVerifiedCredential(
        result,
        key
      );

    if (!stored) {
      return respond(
        {
          error:
            "Credential storage was not accepted. Refresh connection status.",
          storage_confirmed: false,
        },
        409
      );
    }

    return respond(
      {
        success: true,
        credential_stored: true,
        account: "imbondeirotravel",
      },
      201
    );
  } catch {
    // A failed network response does not necessarily
    // mean the database transaction failed.
    // Never automatically retry.

    return respond(
      {
        error:
          "Credential storage outcome could not be confirmed. Refresh connection status before any further attempt.",
        storage_confirmed: false,
      },
      503
    );
  }
}
