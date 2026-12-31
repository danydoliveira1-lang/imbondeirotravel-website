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

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APPROVED_PREVIEW_ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

function respond(body, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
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

  const oauthEnabled =
    process.env.INSTAGRAM_OAUTH_ENABLED === "true";

  const params = requestUrl.searchParams;

  // Controlled synthetic state verification.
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

    const sessionToken = request.cookies.get(
      sessionCookie.name
    )?.value;

    const cookieValue = request.cookies.get(
      INSTAGRAM_OAUTH_STATE_COOKIE
    )?.value;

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

    const response = respond({
      success: true,
      synthetic_test: true,
      state_valid: true,
      oauth_enabled: false,
      token_exchange_enabled: false,
      database_writes: 0,
    });

    // Expire the state cookie after validation.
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

  // Actual OAuth remains disabled by default.
  if (!oauthEnabled) {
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

  // No actual Meta token exchange yet.
  return respond(
    {
      error: "Instagram OAuth is not ready.",
      token_exchange_enabled: false,
      database_writes: 0,
    },
    503
  );
}
