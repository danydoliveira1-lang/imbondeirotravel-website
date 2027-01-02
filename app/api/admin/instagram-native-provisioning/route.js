import { NextResponse } from "next/server";

import {
  getAuthenticatedAdminEmail,
} from "../../../../lib/commandCentreAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APPROVED_ORIGIN =
  "https://my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

const APPROVED_HOST =
  new URL(APPROVED_ORIGIN).host;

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

export async function POST(request) {
  // Approved Development Preview only.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    new URL(request.url).origin !== APPROVED_ORIGIN ||
    request.headers.get("host") !== APPROVED_HOST ||
    process.env.SUPABASE_DEV_URL?.replace(
      /\/$/,
      ""
    ) !==
      "https://suvgbddhdayufulbrxou.supabase.co"
  ) {
    return respond(
      { error: "Not available." },
      404
    );
  }

  // Existing Command Centre administrator authentication.
  let actorEmail = null;

  try {
    actorEmail =
      await getAuthenticatedAdminEmail();
  } catch {
    actorEmail = null;
  }

  if (!actorEmail) {
    return respond(
      { error: "Unauthorised" },
      401
    );
  }

  // Reject missing and cross-origin requests.
  if (
    request.headers.get("origin") !==
    APPROVED_ORIGIN
  ) {
    return respond(
      { error: "Invalid request origin." },
      403
    );
  }

  // Phase 6.3I.8E.9C:
  // Hard-disabled regardless of environment flags.
  // Do not read the body, call Meta, encrypt,
  // or access the credential vault.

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
