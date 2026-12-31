import { NextResponse } from "next/server";
import {
  getAuthenticatedAdminEmail,
} from "../../../../../lib/commandCentreAuth";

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
  // Development Preview only.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map"
  ) {
    return respond(
      { error: "Not available." },
      404
    );
  }

  // Restrict the callback to the approved
  // stable Development Preview address.
  if (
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

  // Disabled unless explicitly enabled.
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

  // Fail closed until secure OAuth state
  // validation and code exchange are implemented.
  return respond(
    {
      error: "Instagram OAuth is not ready.",
      token_exchange_enabled: false,
      database_writes: 0,
    },
    503
  );
}
