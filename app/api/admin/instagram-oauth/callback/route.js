import { NextResponse } from "next/server";

import {
  getAuthenticatedAdminEmail,
  sessionCookie,
} from "../../../../../lib/commandCentreAuth";

import {
  verifyInstagramOAuthState,
  INSTAGRAM_OAUTH_STATE_COOKIE,
  INSTAGRAM_OAUTH_STATE_COOKIE_OPTIONS,
} from "../../../../../lib/instagramOAuthState";

import {
  assertInstagramOAuthVaultReady,
  consumeInstagramOAuthState,
  storeEncryptedInstagramCredential,
  claimInstagramOAuthExchange,
  markInstagramOAuthReviewRequired,
} from "../../../../../lib/instagramOAuthVault";

import {
  exchangeInstagramAuthorizationCode,
} from "../../../../../lib/instagramMetaOAuth";

import {
  encryptInstagramAccessToken,
} from "../../../../../lib/instagramTokenCrypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APPROVED_PREVIEW_ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

const responseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function respond(body, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: responseHeaders,
  });
}

function clearStateCookie(response) {
  response.cookies.set(
    INSTAGRAM_OAUTH_STATE_COOKIE,
    "",
    {
      ...INSTAGRAM_OAUTH_STATE_COOKIE_OPTIONS,
      maxAge: 0,
      expires: new Date(0),
    }
  );

  return response;
}

// Return to a clean Command Centre URL.
// Never include an authorisation code or token.
function finishOAuth(result, clearCookie = false) {
  const url = new URL(
  "/admin/instagram-connection/",
  APPROVED_PREVIEW_ORIGIN
);

  url.searchParams.set(
    "instagram_oauth",
    result
  );

  const response = NextResponse.redirect(url, {
    status: 303,
    headers: responseHeaders,
  });

  return clearCookie
    ? clearStateCookie(response)
    : response;
}

// Reject ambiguous or unsupported callback parameters.
function validCallbackParameters(params) {
  if (
    params.getAll("state").length !== 1 ||
    ![...params.keys()].every(
      (key) => params.getAll(key).length === 1
    )
  ) {
    return false;
  }

  if (params.has("code")) {
    return (
      /^[\x21-\x7e]{1,8192}$/.test(
        params.get("code")
      ) &&
      [...params.keys()].every(
        (key) =>
          key === "state" ||
          key === "code"
      )
    );
  }

  if (params.has("error")) {
    return (
      Boolean(params.get("error")) &&
      [...params.keys()].every((key) =>
        [
          "state",
          "error",
          "error_reason",
          "error_description",
          "error_code",
          "error_message",
        ].includes(key)
      )
    );
  }

  return false;
}

export async function GET(request) {
  const requestUrl = new URL(request.url);

  // Development Preview only.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    requestUrl.origin !== APPROVED_PREVIEW_ORIGIN
  ) {
    return respond(
      { error: "Not available." },
      404
    );
  }

  const params = requestUrl.searchParams;

  const realCallback =
    !params.has("state_test") &&
    (
      params.has("code") ||
      params.has("error") ||
      params.has("state")
    );

  // Require an authenticated administrator.
  let actorEmail;

  try {
    actorEmail = await getAuthenticatedAdminEmail();
  } catch {
    actorEmail = null;
  }

  if (!actorEmail) {
    return realCallback
      ? finishOAuth("session_required")
      : respond(
          { error: "Unauthorised" },
          401
        );
  }

  const oauthEnabled =
    process.env.INSTAGRAM_OAUTH_ENABLED === "true";

  const tokenExchangeEnabled =
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED ===
    "true";

  const sessionToken = request.cookies.get(
    sessionCookie.name
  )?.value;

  const cookieValue = request.cookies.get(
    INSTAGRAM_OAUTH_STATE_COOKIE
  )?.value;

  // Preserve controlled synthetic state verification.
  if (params.has("state_test")) {
    if (oauthEnabled) {
      return respond(
        { error: "State test is unavailable." },
        403
      );
    }

    const validParameters =
      params.getAll("state_test").length === 1 &&
      params.get("state_test") === "1" &&
      params.getAll("state").length === 1 &&
      [...params.keys()].every(
        (key) =>
          key === "state_test" ||
          key === "state"
      );

    let validState = false;

    try {
      validState =
        validParameters &&
        verifyInstagramOAuthState({
          state: params.get("state"),
          cookieValue,
          sessionToken,
        });
    } catch {
      validState = false;
    }

    if (!validState) {
      return respond(
        {
          error: "Invalid or expired OAuth state.",
          synthetic_test: true,
          state_valid: false,
          token_exchange_enabled: false,
          database_writes: 0,
        },
        403
      );
    }

    return clearStateCookie(
      respond({
        success: true,
        synthetic_test: true,
        state_valid: true,
        oauth_enabled: false,
        token_exchange_enabled: false,
        database_writes: 0,
      })
    );
  }

  // First activation safeguard.
  if (!oauthEnabled) {
    if (realCallback) {
      return finishOAuth("disabled");
    }

    return respond(
      {
        error: "Instagram OAuth is disabled.",
        oauth_enabled: false,
        token_exchange_enabled: false,
        database_writes: 0,
      },
      403
    );
  }

  // Independent token exchange safeguard.
  if (!tokenExchangeEnabled) {
    if (realCallback) {
      return finishOAuth("disabled");
    }

    return respond(
      {
        error: "Instagram token exchange is disabled.",
        token_exchange_enabled: false,
        database_writes: 0,
      },
      403
    );
  }

  // Validate callback parameters.
  if (!validCallbackParameters(params)) {
    return finishOAuth("invalid_state");
  }

  const state = params.get("state");

  let validState = false;

  try {
    validState = verifyInstagramOAuthState({
      state,
      cookieValue,
      sessionToken,
    });
  } catch {
    validState = false;
  }

  if (!validState) {
    return finishOAuth("invalid_state");
  }

     let claimAttempted = false;
  let stage = "vault_configuration";

  try {
    assertInstagramOAuthVaultReady();

    stage = "state_consumption";

    const consumed =
      await consumeInstagramOAuthState(
        state,
        sessionToken
      );

    if (consumed !== true) {
      return finishOAuth("invalid_state", true);
    }

    if (params.has("error")) {
      return finishOAuth(
        params.get("error") === "access_denied"
          ? "cancelled"
          : "failed",
        true
      );
    }

    stage = "connection_claim";
    claimAttempted = true;

    const claimed =
      await claimInstagramOAuthExchange(
        state,
        sessionToken
      );

    if (claimed !== true) {
      return finishOAuth(
        "connection_blocked",
        true
      );
    }

    stage = "meta_authorization";

    const {
      accessToken,
      identity,
      tokenExpiresAt,
    } = await exchangeInstagramAuthorizationCode(
      params.get("code")
    );

    stage = "token_encryption";

    const encrypted =
      encryptInstagramAccessToken(
        accessToken,
        identity
      );

    stage = "credential_storage";

    const stored =
      await storeEncryptedInstagramCredential({
        state,
        sessionToken,
        identity,
        encrypted,
        tokenExpiresAt,
      });

    if (stored !== true) {
      throw new Error(
        "Protected credential storage was not confirmed."
      );
    }

    return finishOAuth("connected", true);

  } catch (error) {
    let diagnostic = "operation_failed";

    if (stage === "meta_authorization") {
      const metaStages = new Set([
        "code_exchange",
        "token_inspection",
        "business_verification",
        "instagram_account_lookup",
        "meta_request",
      ]);

      const validationStages = new Map([
        [
          "Invalid Instagram OAuth configuration.",
          "meta_configuration",
        ],
        [
          "Invalid Instagram authorisation code.",
          "authorization_code_validation",
        ],
        [
          "Invalid Instagram token response.",
          "token_response_validation",
        ],
        [
          "Instagram token permissions not approved.",
          "token_permissions_validation",
        ],
        [
          "Invalid Instagram token expiry.",
          "token_expiry_validation",
        ],
        [
          "Unapproved Instagram business portfolio.",
          "business_portfolio_validation",
        ],
        [
          "Exactly one Instagram account is required.",
          "instagram_account_selection",
        ],
        [
          "Unapproved Instagram account.",
          "instagram_account_validation",
        ],
      ]);

      if (metaStages.has(error?.metaStage)) {
        stage = error.metaStage;

        if (
          typeof error?.metaDiagnostic === "string" &&
          /^(?:network_or_timeout|invalid_response|invalid_json|response_too_large|http_[1-5][0-9]{2}(?:_meta_[0-9]{1,9}(?:_sub_[0-9]{1,9})?)?)$/.test(
            error.metaDiagnostic
          )
        ) {
          diagnostic = error.metaDiagnostic;
        }

      } else if (
        validationStages.has(error?.message)
      ) {
        stage = validationStages.get(
          error.message
        );

        diagnostic = "validation_failed";
      }
    }

    if (
      [
        "state_consumption",
        "connection_claim",
        "credential_storage",
      ].includes(stage) &&
      typeof error?.vaultDiagnostic === "string" &&
      /^(?:network_or_timeout|invalid_response|http_[1-5][0-9]{2}(?:_(?:[A-Z0-9]{5}|PGRST[0-9]{3}))?)$/.test(
        error.vaultDiagnostic
      )
    ) {
      diagnostic = error.vaultDiagnostic;
    }

    console.error(
      JSON.stringify({
        event: "instagram_oauth_failure",
        stage,
        diagnostic,
      })
    );

    if (claimAttempted) {
      try {
        await markInstagramOAuthReviewRequired(
          state,
          sessionToken
        );
      } catch {
        // Reservation remains persistent
        // even if this call fails.
      }

      return finishOAuth(
        "review_required",
        true
      );
    }

    return finishOAuth("failed", true);
  }
}
