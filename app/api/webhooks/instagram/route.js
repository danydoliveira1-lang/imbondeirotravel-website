import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { instagramSupabaseRequest } from "../../../../lib/instagramSupabase";
import { storeInstagramTestMessage } from "../../../../lib/instagramTestStorage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_MESSAGE_LENGTH = 10000;

// Existing GET verification — preserved.
export async function GET(request) {
  const { searchParams } = new URL(request.url);

  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const expectedToken =
    process.env.META_INSTAGRAM_VERIFY_TOKEN;

  if (!expectedToken) {
    return NextResponse.json(
      { error: "Webhook verification is not configured." },
      { status: 503 }
    );
  }

  if (
    mode !== "subscribe" ||
    !token ||
    token !== expectedToken ||
    challenge === null
  ) {
    return new Response("Forbidden", { status: 403 });
  }

  return new Response(challenge, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

// Existing HMAC-SHA256 verification — preserved.
function verifyMetaSignature(rawBody, signature, appSecret) {
  if (!signature || !appSecret) return false;

  const match = /^sha256=([a-fA-F0-9]{64})$/.exec(signature);

  if (!match) return false;

  const expected = createHmac("sha256", appSecret)
    .update(rawBody)
    .digest();

  const received = Buffer.from(match[1], "hex");

  return (
    received.length === expected.length &&
    timingSafeEqual(received, expected)
  );
}

// Extract only supported incoming text messages.
// No customer information is written to the database.
function extractInstagramMessages(event) {
  const messages = [];
  const seenMessageIds = new Set();

  let inspected = 0;
  let ignored = 0;

  for (const entry of event.entry) {
    if (
      !entry ||
      typeof entry !== "object" ||
      !Array.isArray(entry.messaging)
    ) {
      continue;
    }

    for (const item of entry.messaging) {
      inspected += 1;

      if (!item || typeof item !== "object") {
        ignored += 1;
        continue;
      }

      const senderId = item.sender?.id;
      const recipientId = item.recipient?.id;
      const messageId = item.message?.mid;
      const messageText = item.message?.text;

      const isValid =
        typeof senderId === "string" &&
        senderId.length > 0 &&
        senderId.length <= 255 &&
        typeof recipientId === "string" &&
        recipientId.length > 0 &&
        typeof messageId === "string" &&
        messageId.length > 0 &&
        messageId.length <= 255 &&
        typeof messageText === "string" &&
        messageText.trim().length > 0 &&
        messageText.length <= MAX_MESSAGE_LENGTH &&
        item.message?.is_echo !== true &&
        senderId !== recipientId &&
        !seenMessageIds.has(messageId);

      if (!isValid) {
        ignored += 1;
        continue;
      }

      seenMessageIds.add(messageId);

      messages.push({
        source: "instagram",
        status: "new",
        customer_name: "Instagram customer",
        customer_email: null,
        customer_phone: null,
        subject: "Instagram Direct Message",
        message: messageText.trim(),
        external_message_id: messageId,
        external_thread_id: senderId,
      });
    }
  }

  return {
    messages,
    inspected,
    ignored,
  };
}

function jsonResponse(body, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request) {
  const appSecret = process.env.META_APP_SECRET;

  if (!appSecret) {
    return jsonResponse(
      { error: "Webhook security is not configured." },
      503
    );
  }

  const signature = request.headers.get(
    "x-hub-signature-256"
  );

  const contentLength = Number(
    request.headers.get("content-length")
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_BODY_BYTES
  ) {
    return new Response("Payload too large", {
      status: 413,
    });
  }

  let rawBody;

  try {
    rawBody = Buffer.from(await request.arrayBuffer());
  } catch {
    return new Response("Invalid request", {
      status: 400,
    });
  }

  if (rawBody.length > MAX_BODY_BYTES) {
    return new Response("Payload too large", {
      status: 413,
    });
  }

  if (!verifyMetaSignature(rawBody, signature, appSecret)) {
    return new Response("Forbidden", {
      status: 403,
    });
  }

  let event;

  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return new Response("Invalid JSON", {
      status: 400,
    });
  }

  if (
    !event ||
    typeof event !== "object" ||
    Array.isArray(event) ||
    event.object !== "instagram" ||
    !Array.isArray(event.entry)
  ) {
    return new Response("Unsupported event", {
      status: 400,
    });
  }

  // Default: no message processing.
  const requestedMode = process.env.INSTAGRAM_WEBHOOK_MODE;

  const processingMode =
  requestedMode === "dry_run" ||
  requestedMode === "dev_read_test" ||
  requestedMode === "dev_store_test"
    ? requestedMode
    : "disabled";

  if (processingMode === "disabled") {
    return jsonResponse({
      received: true,
      processing: "disabled",
    });
  }
// Controlled synthetic webhook storage.
if (processingMode === "dev_store_test") {
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map"
  ) {
    return jsonResponse(
      { error: "Not available." },
      404
    );
  }

  if (
    process.env.INSTAGRAM_TEST_STORAGE_ENABLED !== "true"
  ) {
    return jsonResponse(
      {
        error: "Instagram test storage is disabled.",
        database_writes: 0,
      },
      403
    );
  }

  // Only this exact synthetic fixture is permitted.
  const testMessage = {
    accountId: "imbondeiro-dev-test",
    senderId: "test-sender-webhook-001",
    messageId: "test-message-webhook-001",
    messageText:
      "Hello Imbondeiro Travel! This is a synthetic webhook integration test.",
  };

  const entry = event.entry[0];
  const items = entry?.messaging;

  if (
    event.entry.length !== 1 ||
    entry?.id !== testMessage.accountId ||
    !Array.isArray(items) ||
    items.length !== 1
  ) {
    return jsonResponse(
      {
        error: "Unsupported synthetic test event.",
        database_writes: 0,
      },
      400
    );
  }

  const item = items[0];

  if (
    item?.sender?.id !== testMessage.senderId ||
    item?.recipient?.id !== testMessage.accountId ||
    item?.message?.mid !== testMessage.messageId ||
    item?.message?.text !== testMessage.messageText ||
    item?.message?.is_echo === true
  ) {
    return jsonResponse(
      {
        error: "Only the approved synthetic message is permitted.",
        database_writes: 0,
      },
      400
    );
  }

  try {
    const stored = await storeInstagramTestMessage(
      testMessage
    );

    return jsonResponse(
      {
        received: true,
        processing: "dev_store_test",
        environment: "development",
        synthetic_test: true,
        was_duplicate: stored.was_duplicate,
        message_inserted: !stored.was_duplicate,
      },
      200
    );
  } catch {
    console.error(
      "Instagram synthetic webhook storage failed."
    );

    return jsonResponse(
      {
        received: false,
        error: "Synthetic webhook storage failed.",
      },
      503
    );
  }
}
  const result = extractInstagramMessages(event);
  
  // Optional development-only, read-only database check.
  // Never activated by dry_run mode.
  if (processingMode === "dev_read_test") {
    
    try {
      await instagramSupabaseRequest("enquiries", {
        method: "GET",
        query: "select=id&limit=1",
      });

      return jsonResponse({
        received: true,
        processing: "dev_read_test",
        development_database_connected: true,
        database_writes: 0,
      });
    } catch (error) {
      console.error(
        "Instagram development database connection failed:",
        error.message
      );

      return jsonResponse(
        {
          received: false,
          processing: "dev_read_test",
          development_database_connected: false,
          database_writes: 0,
        },
        503
      );
    }
  }
  // Dry run: no Supabase reads or writes.
  // Never return customer message content or identifiers.
  return jsonResponse({
    received: true,
    processing: "dry_run",
    inspected_events: result.inspected,
    accepted_messages: result.messages.length,
    ignored_events: result.ignored,
    database_writes: 0,
  });
}
