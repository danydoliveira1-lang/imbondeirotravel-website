import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import {
  getAuthenticatedAdminEmail,
} from "../../../lib/commandCentreAuth";

import {
  approvedInstagramUsername,
  assertInstagramOAuthVaultReady,
  getInstagramOAuthConnectionStatus,
} from "../../../lib/instagramOAuthVault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  title: "Instagram Connection | Imbondeiro Travel",
  robots: {
    index: false,
    follow: false,
  },
 referrer: "same-origin",
};

const APPROVED_HOST =
  "my-imbondeirotravel-git-feature-africa-167fcd-imbondeiro-travel.vercel.app";

const statusLabels = {
  not_connected: "Not connected",
  connecting: "Connecting",
  connected: "Credential stored",
  review_required: "Review required",
  unavailable: "Unavailable",
};

const statusColours = {
  not_connected: "#6B7280",
  connecting: "#1D4ED8",
  connected: "#166534",
  review_required: "#92400E",
  unavailable: "#991B1B",
};

const styles = {
  page: {
    minHeight: "100vh",
    background: "#F6F4EE",
    color: "#19382B",
    padding: "clamp(20px, 5vw, 64px) 20px",
    fontFamily: "Arial, sans-serif",
  },

  container: {
    maxWidth: 760,
    margin: "0 auto",
  },

  card: {
    background: "#FFFFFF",
    border: "1px solid #E4E1D7",
    borderRadius: 18,
    padding: "clamp(22px, 5vw, 36px)",
    boxShadow: "0 10px 35px rgba(25, 56, 43, 0.06)",
  },

  row: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    padding: "16px 0",
    borderBottom: "1px solid #E9E7E0",
  },

  muted: {
    color: "#6B7280",
    fontSize: 14,
    lineHeight: 1.6,
  },

  link: {
    color: "#19382B",
    fontWeight: 600,
    textDecoration: "underline",
    fontSize: 14,
  },
};

function getFeedback(result, status) {
  switch (result) {
    case "connected":
      return status === "connected"
        ? "The encrypted Instagram credential is stored successfully."
        : "The connection has not been confirmed. Review the current status.";

    case "cancelled":
      return "Instagram authorisation was cancelled.";

    case "connection_blocked":
      return "An existing connection or reservation prevented another authorisation attempt.";

    case "review_required":
      return "The authorisation outcome requires review before another attempt.";

    case "invalid_state":
      return "The authentication state was invalid or expired.";

    case "session_required":
      return "Your administrator session must be active before connecting.";

    case "disabled":
      return "Instagram authorisation is currently disabled.";

    case "failed":
      return "Instagram authorisation could not be completed.";

    default:
      return null;
  }
}

export default async function InstagramConnectionPage({
  searchParams,
}) {
  const requestHeaders = await headers();

  // Approved Development Preview only.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !==
      "feature/africa-middle-east-map" ||
    requestHeaders.get("host") !== APPROVED_HOST
  ) {
    notFound();
  }

  // Authenticate before reading the connection status.
  let actorEmail;

  try {
    actorEmail =
      await getAuthenticatedAdminEmail();
  } catch {
    actorEmail = null;
  }

  if (!actorEmail) {
    redirect("/admin/");
  }

  const oauthEnabled =
    process.env.INSTAGRAM_OAUTH_ENABLED === "true";

  const tokenExchangeEnabled =
    process.env.INSTAGRAM_OAUTH_TOKEN_EXCHANGE_ENABLED ===
    "true";

  let connectionStatus = "unavailable";

  try {
    connectionStatus =
      await getInstagramOAuthConnectionStatus();
  } catch {
    connectionStatus = "unavailable";
  }

  let configurationReady = false;

  if (oauthEnabled && tokenExchangeEnabled) {
    try {
      assertInstagramOAuthVaultReady();

      configurationReady =
        approvedInstagramUsername() === "imbondeirotravel" &&
        process.env.META_UNIFIED_LOGIN_APP_ID ===
          "1503264691192156" &&
        process.env.META_UNIFIED_LOGIN_CONFIG_ID ===
          "1755328819348081" &&
        Boolean(
          process.env.META_UNIFIED_LOGIN_APP_SECRET
        );
    } catch {
      configurationReady = false;
    }
  }

  const canConnect =
    oauthEnabled &&
    tokenExchangeEnabled &&
    configurationReady &&
    connectionStatus === "not_connected";

  const params = await searchParams;

  const result =
    typeof params?.instagram_oauth === "string"
      ? params.instagram_oauth
      : null;

  const feedback = getFeedback(
    result,
    connectionStatus
  );

  let instruction =
    "Authorisation will become available following controlled activation.";

  if (canConnect) {
    instruction =
      "Connect only the official Imbondeiro Travel Instagram account.";
  } else if (connectionStatus === "connected") {
    instruction =
      "An encrypted credential exists. Its live Meta access still requires verification.";
  } else if (connectionStatus === "connecting") {
    instruction =
      "An authorisation reservation already exists. Refresh the status.";
  } else if (connectionStatus === "review_required") {
    instruction =
      "Review the previous authorisation attempt before reconnecting.";
  } else if (
    connectionStatus === "unavailable" ||
    (
      oauthEnabled &&
      tokenExchangeEnabled &&
      !configurationReady
    )
  ) {
       const checks = [
      [
        "Command Centre session secret",
        Boolean(
          process.env.COMMAND_CENTRE_SESSION_SECRET
        ),
      ],
      [
        "Token encryption key format",
        /^[a-fA-F0-9]{64}$/.test(
          process.env.META_UNIFIED_LOGIN_TOKEN_ENCRYPTION_KEY || ""
        ),
      ],
      [
        "Official Instagram username",
        process.env.META_UNIFIED_LOGIN_INSTAGRAM_USERNAME ===
          "imbondeirotravel",
      ],
      [
        "Meta application ID",
        process.env.META_UNIFIED_LOGIN_APP_ID ===
          "1503264691192156",
      ],
      [
        "Meta configuration ID",
        process.env.META_UNIFIED_LOGIN_CONFIG_ID ===
          "1755328819348081",
      ],
      [
        "Meta application secret",
        Boolean(
          process.env.META_UNIFIED_LOGIN_APP_SECRET
        ),
      ],
    ];

    const failedChecks = checks
      .filter(([, passed]) => !passed)
      .map(([name]) => name);

    instruction =
      connectionStatus === "unavailable"
        ? "Private credential vault status unavailable."
        : failedChecks.length > 0
          ? "Configuration check failed: " +
            failedChecks.join(", ") +
            "."
          : "Vault readiness check failed.";
  }

  return (
    <main style={styles.page}>
      <div style={styles.container}>

        <a href="/admin/" style={styles.link}>
          ← Back to Command Centre
        </a>

        <div
          style={{
            marginTop: 36,
            marginBottom: 24,
          }}
        >
          <div
            style={{
              fontSize: 12,
              letterSpacing: 2,
              fontWeight: 700,
              color: "#8D7441",
              textTransform: "uppercase",
            }}
          >
            Imbondeiro Travel · Command Centre
          </div>

          <h1
            style={{
              fontSize: "clamp(28px, 5vw, 38px)",
              margin: "12px 0 8px",
              fontWeight: 600,
            }}
          >
            Instagram Connection
          </h1>

          <p style={styles.muted}>
            Secure account authorisation · Development
          </p>
        </div>

        <section style={styles.card}>

          <div
            style={{
              fontSize: 22,
              fontWeight: 600,
              overflowWrap: "anywhere",
            }}
          >
            @imbondeirotravel
          </div>

          <p style={styles.muted}>
            Official Imbondeiro Travel Instagram account
          </p>

          <div style={styles.row}>
            <span>Connection status</span>

            <strong
              style={{
                color:
                  statusColours[connectionStatus] ||
                  "#991B1B",
              }}
            >
              {statusLabels[connectionStatus] ||
                "Unavailable"}
            </strong>
          </div>

          <div style={styles.row}>
            <span>Private credential vault</span>

            <strong>
              {connectionStatus === "unavailable"
                ? "Unavailable"
                : "Status available"}
            </strong>
          </div>

          <div style={styles.row}>
            <span>Authorisation</span>

            <strong>
              {!oauthEnabled || !tokenExchangeEnabled
                ? "Disabled"
                : configurationReady
                  ? "Enabled"
                  : "Unavailable"}
            </strong>
          </div>

          {feedback && (
            <div
              role="status"
              style={{
                marginTop: 24,
                padding: 16,
                background: "#F6F4EE",
                borderRadius: 10,
                lineHeight: 1.6,
              }}
            >
              {feedback}
            </div>
          )}

          <form
            method="post"
            action="/api/admin/instagram-oauth/start/"
            style={{ marginTop: 28 }}
          >
            <button
              type="submit"
              disabled={!canConnect}
              style={{
                width: "100%",
                padding: "15px 20px",
                border: 0,
                borderRadius: 10,
                fontSize: 15,
                fontWeight: 700,
                background: canConnect
                  ? "#19382B"
                  : "#E5E7EB",
                color: canConnect
                  ? "#FFFFFF"
                  : "#6B7280",
                cursor: canConnect
                  ? "pointer"
                  : "not-allowed",
              }}
            >
              Connect Instagram
            </button>
          </form>

          <p
            style={{
              ...styles.muted,
              textAlign: "center",
              marginTop: 16,
            }}
          >
            {instruction}
          </p>

          <div
            style={{
              textAlign: "center",
              marginTop: 24,
            }}
          >
            <a
              href="/admin/instagram-connection/"
              style={styles.link}
            >
              Refresh connection status
            </a>
          </div>
                <section
  aria-labelledby="instagram-native-provisioning-heading"
  style={{
    marginTop: 28,
    paddingTop: 24,
    borderTop: "1px solid #E9E7E0",
  }}
>
  <h2
    id="instagram-native-provisioning-heading"
    style={{
      margin: "0 0 12px",
      fontSize: 19,
      fontWeight: 600,
      color: "#19382B",
    }}
  >
    Native Instagram connection
  </h2>

  <div style={styles.row}>
    <span>Native token provisioning</span>
    <strong>Disabled</strong>
  </div>

  <label
    htmlFor="instagram-native-token"
    style={{
      display: "block",
      marginTop: 18,
      marginBottom: 8,
      fontSize: 14,
      fontWeight: 600,
    }}
  >
    Secure Meta access token
  </label>

  <input
    id="instagram-native-token"
    type="password"
    disabled
    autoComplete="off"
    placeholder="Available after controlled activation"
    aria-describedby="instagram-native-provisioning-help"
    style={{
      boxSizing: "border-box",
      width: "100%",
      padding: "13px 14px",
      border: "1px solid #E4E1D7",
      borderRadius: 10,
      fontSize: 14,
      background: "#F6F4EE",
      color: "#6B7280",
      cursor: "not-allowed",
    }}
  />

  <button
    type="button"
    disabled
    style={{
      width: "100%",
      marginTop: 14,
      padding: "15px 20px",
      border: 0,
      borderRadius: 10,
      fontSize: 15,
      fontWeight: 700,
      background: "#E5E7EB",
      color: "#6B7280",
      cursor: "not-allowed",
    }}
  >
    Validate and connect Instagram
  </button>

  <p
    id="instagram-native-provisioning-help"
    style={{
      ...styles.muted,
      marginTop: 14,
    }}
  >
    Native token provisioning is disabled. Do not
    enter or share an access token until controlled
    activation has been approved.
  </p>
</section>
        </section>

        <p
          style={{
            ...styles.muted,
            textAlign: "center",
            marginTop: 24,
          }}
        >
          Development only. Sending, replying and automatic
          message storage remain disabled.
        </p>

      </div>
    </main>
  );
}
