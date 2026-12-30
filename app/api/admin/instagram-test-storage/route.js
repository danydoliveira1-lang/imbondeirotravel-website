
import { NextResponse } from "next/server";
import { getAuthenticatedAdminEmail } from "../../../../lib/commandCentreAuth";
import { storeInstagramTestMessage } from "../../../../lib/instagramTestStorage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function respond(body, status) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request) {
  // Only our approved Development Preview branch.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map"
  ) {
    return respond({ error: "Not available." }, 404);
  }

  // Only authenticated Command Centre administrators.
  const actorEmail = await getAuthenticatedAdminEmail();

  if (!actorEmail) {
    return respond({ error: "Unauthorised" }, 401);
  }

  // Reject cross-origin browser requests.
  const origin = request.headers.get("origin");
  const expectedOrigin = new URL(request.url).origin;

  if (!origin || origin !== expectedOrigin) {
    return respond(
      { error: "Invalid request origin." },
      403
    );
  }

  // Test storage must be explicitly enabled.
  if (
    process.env.INSTAGRAM_TEST_STORAGE_ENABLED !==
    "true"
  ) {
    return respond(
      {
        error: "Instagram test storage is disabled.",
        storage_enabled: false,
        database_writes: 0,
      },
      403
    );
  }

  // Fixed synthetic payload.
  // No external message data is accepted.
  const testMessage = {
    accountId: "imbondeiro-dev-test",
    senderId: "test-sender-002",
    messageId: "test-message-002",
    messageText:
      "Hello Imbondeiro Travel! I would like more information about your cultural experiences in Angola.",
  };

  try {
    const result = await storeInstagramTestMessage(
      testMessage
    );

    return respond(
      {
        success: true,
        environment: "development",
        synthetic_test: true,
        storage_enabled: true,
        conversation_id: result.conversation_id,
        message_id: result.message_id,
        was_duplicate: result.was_duplicate,
        message_inserted: !result.was_duplicate,
      },
      result.was_duplicate ? 200 : 201
    );
  } catch (error) {
    console.error(
      "Instagram synthetic storage test failed:",
      error instanceof Error
        ? error.message
        : "Unknown error"
    );

    return respond(
      {
        error: "Instagram test storage failed.",
        synthetic_test: true,
      },
      503
    );
  }
}
