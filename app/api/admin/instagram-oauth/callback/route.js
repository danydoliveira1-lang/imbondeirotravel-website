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

  try {
    assertInstagramOAuthVaultReady();

    // Atomically consume the database-backed state.
    const consumed =
      await consumeInstagramOAuthState(
        state,
        sessionToken
      );

    if (consumed !== true) {
      return finishOAuth(
        "invalid_state",
        true
      );
    }

    // Handle cancellation without reserving token exchange.
    if (params.has("error")) {
      return finishOAuth(
        params.get("error") === "access_denied"
          ? "cancelled"
          : "failed",
        true
      );
    }

    // Acquire the exclusive authorisation reservation.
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

    // Meta exchange is permitted only after reservation.
    const {
      accessToken,
      identity,
      tokenExpiresAt,
    } = await exchangeInstagramAuthorizationCode(
      params.get("code")
    );

    // Encrypt the verified credential.
    const encrypted =
      encryptInstagramAccessToken(
        accessToken,
        identity
      );

    // Store using the protected reservation-aware RPC.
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

    return finishOAuth(
      "connected",
      true
    );

  } catch {
    if (claimAttempted) {
      try {
        await markInstagramOAuthReviewRequired(
          state,
          sessionToken
        );
      } catch {
        // The reservation remains persistent even
        // if the review-status update fails.
      }

      return finishOAuth(
        "review_required",
        true
      );
    }

    return finishOAuth(
      "failed",
      true
    );
  }
}
