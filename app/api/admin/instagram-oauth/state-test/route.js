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

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APPROVED_PREVIEW_ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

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
  // Development Preview only.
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

  // Synthetic testing is only permitted
  // while actual OAuth remains disabled.
  if (
    process.env.INSTAGRAM_OAUTH_ENABLED === "true"
  ) {
    return respond(
      { error: "State test is unavailable." },
      403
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

  try {
    const { state, cookieValue } =
      createInstagramOAuthState(sessionToken);

    // Local synthetic callback only.
    // No Meta API requests.
    const callbackUrl = new URL(
      "/api/admin/instagram-oauth/callback/",
      APPROVED_PREVIEW_ORIGIN
    );

    callbackUrl.searchParams.set(
      "state_test",
      "1"
    );

    callbackUrl.searchParams.set(
      "state",
      state
    );

    const response = NextResponse.redirect(
      callbackUrl,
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
  } catch {
    return respond(
      {
        error: "Unable to prepare OAuth state test.",
      },
      503
    );
  }
}
