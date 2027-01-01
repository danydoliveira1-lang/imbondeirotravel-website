import { NextResponse } from "next/server";

import {
  getAuthenticatedAdminEmail,
  sessionCookie,
} from "../../../../../lib/commandCentreAuth";

import {
  createInstagramOAuthState,
  INSTAGRAM_OAUTH_STATE_COOKIE,
  INSTAGRAM_OAUTH_STATE_COOKIE_OPTIONS,
} from "../../../../../lib/instagramOAuthState";

import {
  approvedInstagramUsername,
  assertInstagramOAuthVaultReady,
  registerInstagramOAuthState,
  getInstagramOAuthConnectionStatus,
} from "../../../../../lib/instagramOAuthVault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APPROVED_PREVIEW_ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

const REDIRECT_URI =
  `${APPROVED_PREVIEW_ORIGIN}/api/admin/instagram-oauth/callback/`;

const APPROVED_APP_ID = "1503264691192156";
const APPROVED_CONFIG_ID = "1755328819348081";

const responseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function respond(body, status) {
  return NextResponse.json(body, {
    status,
    headers: responseHeaders,
  });
}

export async function POST(request) {
  // Restrict to the approved Development Preview.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    new URL(request.url).origin !==
      APPROVED_PREVIEW_ORIGIN
  ) {
    return respond(
      { error: "Not available." },
      404
    );
  }

  // Require an authenticated administrator.
  let actorEmail;

  try {
    actorEmail = await getAuthenticatedAdminEmail();
  } catch {
    actorEmail = null;
  }

  if (!actorEmail) {
    return respond(
      { error: "Unauthorised" },
      401
    );
  }

  // Reject cross-origin requests.
  if (
    request.headers.get("origin") !==
    APPROVED_PREVIEW_ORIGIN
  ) {
    return respond(
      { error: "Invalid request origin." },
      403
    );
  }

  // First activation safeguard.
  if (
    process.env.INSTAGRAM_OAUTH_ENABLED !== "true"
  ) {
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
  if (
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED !==
    "true"
  ) {
    return respond(
      {
        error: "Instagram token exchange is disabled.",
        token_exchange_enabled: false,
        database_writes: 0,
      },
      403
    );
  }

  const appId =
    process.env.META_UNIFIED_LOGIN_APP_ID;

  const configId =
    process.env.META_UNIFIED_LOGIN_CONFIG_ID;

  const appSecret =
    process.env.META_UNIFIED_LOGIN_APP_SECRET;

  // Ensure the expected Meta application is used.
  if (
    appId !== APPROVED_APP_ID ||
    configId !== APPROVED_CONFIG_ID ||
    !appSecret
  ) {
    return respond(
      {
        error: "Invalid Meta authentication configuration.",
      },
      503
    );
  }

  const sessionToken = request.cookies.get(
    sessionCookie.name
  )?.value;

  if (!sessionToken) {
    return respond(
      { error: "Unauthorised" },
      401
    );
  }

    let stage = "vault_readiness";

  try {
    assertInstagramOAuthVaultReady();

    if (
      approvedInstagramUsername() !==
      "imbondeirotravel"
    ) {
      throw new Error(
        "Invalid approved Instagram account."
      );
    }

    stage = "connection_status";

    const connectionStatus =
      await getInstagramOAuthConnectionStatus();

    if (connectionStatus !== "not_connected") {
      return respond(
        {
          error:
            "An Instagram connection or authorisation reservation already exists.",
          connection_status: connectionStatus,
          database_writes: 0,
        },
        409
      );
    }

    stage = "state_generation";

    const { state, cookieValue } =
      createInstagramOAuthState(sessionToken);

    const loginUrl = new URL(
      "https://www.facebook.com/dialog/oauth"
    );

    loginUrl.searchParams.set("client_id", appId);
    loginUrl.searchParams.set("config_id", configId);
    loginUrl.searchParams.set("redirect_uri", REDIRECT_URI);
    loginUrl.searchParams.set("response_type", "code");
    loginUrl.searchParams.set("prompt", "login");
    loginUrl.searchParams.set("state", state);

    stage = "state_registration";

    const registered =
      await registerInstagramOAuthState(
        state,
        sessionToken
      );

    if (registered !== true) {
      return respond(
        {
          error:
            "Unable to register Instagram authentication state.",
        },
        503
      );
    }

    stage = "redirect_creation";

    const response = NextResponse.redirect(
      loginUrl,
      {
        status: 303,
        headers: responseHeaders,
      }
    );

    response.cookies.set(
      INSTAGRAM_OAUTH_STATE_COOKIE,
      cookieValue,
      INSTAGRAM_OAUTH_STATE_COOKIE_OPTIONS
    );

    return response;

  } catch (error) {
    const diagnostic = error?.vaultDiagnostic;

    return respond(
      {
        error:
          "Unable to initiate Instagram authentication.",
        stage,
        ...(
          typeof diagnostic === "string" &&
          /^(?:network_or_timeout|invalid_response|http_[1-5][0-9]{2}(?:_(?:[A-Z0-9]{5}|PGRST[0-9]{3}))?)$/.test(
            diagnostic
          )
            ? { vault_diagnostic: diagnostic }
            : {}
        ),
      },
      503
    );
  }
}
