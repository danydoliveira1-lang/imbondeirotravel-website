"use client";

import { useEffect, useRef, useState } from "react";

const API = "/api/admin/instagram-native-provisioning/";

const SAFE_STAGES = new Set([
  "development_restriction",
  "native_provisioning_disabled",
  "oauth_must_remain_disabled",
  "configuration",
  "configuration_changed",
  "invalid_token_input",
  "token_inspection",
  "token_identity",
  "token_permissions",
  "granular_permissions",
  "token_expiry",
  "business_verification",
  "business_identity",
  "account_lookup",
  "account_count",
  "account_identity",
  "encryption",
  "validation",
]);

function outcome(status, data) {
  if (
    status === 201 &&
    data?.success === true &&
    data.credential_stored === true &&
    data.account === "imbondeirotravel"
  ) {
    return "Encrypted credential stored. Refresh connection status. Do not submit again.";
  }

  if (status === 422) {
    const stage = SAFE_STAGES.has(data?.stage)
      ? data.stage
      : "validation";

    return (
      "Credential validation failed (" +
      stage +
      "). Review the result before another attempt."
    );
  }

  if (status === 401) {
    return "Administrator session required. Sign in again before continuing.";
  }

  if (status === 403 || status === 404) {
    return "Native provisioning is unavailable. Refresh connection status.";
  }

  if (
    status === 400 ||
    status === 413 ||
    status === 415
  ) {
    return "The credential request was rejected. Review the result before another attempt.";
  }

  if (status === 409) {
    return "The connection or storage request was not accepted. Refresh connection status before continuing.";
  }

  return "Credential storage outcome is not confirmed. Refresh connection status before any further attempt.";
}

export default function NativeProvisioningForm({
  enabled = false,
}) {
  const inputRef = useRef(null);
  const attemptRef = useRef(false);

  const [hydrated, setHydrated] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!enabled && inputRef.current) {
      inputRef.current.value = "";
    }
  }, [enabled]);

  const available =
    enabled === true && hydrated;

  const disabled =
    !available || attempted || busy;

  async function handleSubmit(event) {
    event.preventDefault();

    if (
      !available ||
      attemptRef.current ||
      !inputRef.current
    ) {
      return;
    }

    // Never place the credential in React state
    // or persistent browser storage.

    let accessToken = inputRef.current.value;

    inputRef.current.value = "";

    if (
      !/^[\x21-\x7e]{1,16384}$/.test(accessToken)
    ) {
      accessToken = "";

      setFeedback(
        "Enter a valid Meta access token before continuing."
      );

      return;
    }

    // Prevent simultaneous submissions
    // and automatic retries.

    attemptRef.current = true;

    setAttempted(true);
    setBusy(true);

    setFeedback(
      "Validating the official Instagram account…"
    );

    try {
      const pending = fetch(API, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "same-origin",

        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },

        body: JSON.stringify({
          accessToken,
        }),
      });

      accessToken = "";

      const response = await pending;

      let data = null;

      try {
        data = await response.json();
      } catch {
        data = null;
      }

      // Never display arbitrary response text
      // or credential data.

      setFeedback(
        outcome(response.status, data)
      );
    } catch {
      setFeedback(
        "Credential storage outcome is not confirmed. Refresh connection status before any further attempt."
      );
    } finally {
      accessToken = "";
      setBusy(false);
    }
  }

  return (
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

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          padding: "16px 0",
          borderBottom: "1px solid #E9E7E0",
        }}
      >
        <span>Native token provisioning</span>

        <strong>
          {!enabled
            ? "Disabled"
            : attempted
              ? "Review result"
              : "Enabled"}
        </strong>
      </div>

      <form
        method="post"
        onSubmit={handleSubmit}
        autoComplete="off"
        aria-busy={busy}
      >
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
          ref={inputRef}
          id="instagram-native-token"
          type="password"
          disabled={disabled}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={16384}
          placeholder={
            enabled
              ? "Paste the approved Meta access token"
              : "Available after controlled activation"
          }
          aria-describedby="instagram-native-provisioning-help"
          style={{
            boxSizing: "border-box",
            width: "100%",
            padding: "13px 14px",
            border: "1px solid #E4E1D7",
            borderRadius: 10,
            fontSize: 14,
            background: disabled
              ? "#F6F4EE"
              : "#FFFFFF",
            color: "#19382B",
            cursor: disabled
              ? "not-allowed"
              : "text",
          }}
        />

        <button
          type="submit"
          disabled={disabled}
          style={{
            width: "100%",
            marginTop: 14,
            padding: "15px 20px",
            border: 0,
            borderRadius: 10,
            fontSize: 15,
            fontWeight: 700,
            background: disabled
              ? "#E5E7EB"
              : "#19382B",
            color: disabled
              ? "#6B7280"
              : "#FFFFFF",
            cursor: disabled
              ? "not-allowed"
              : "pointer",
          }}
        >
          {busy
            ? "Validating…"
            : "Validate and connect Instagram"}
        </button>
      </form>

      <p
        id="instagram-native-provisioning-help"
        style={{
          marginTop: 14,
          color: "#6B7280",
          fontSize: 14,
          lineHeight: 1.6,
        }}
      >
        {enabled
          ? "Use only the approved official account credential. One submission is permitted per page load."
          : "Native token provisioning is disabled. Do not enter or share an access token until controlled activation has been approved."}
      </p>

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          style={{
            overflowWrap: "anywhere",
            padding: 14,
            borderRadius: 10,
            background: "#F6F4EE",
            fontSize: 14,
            lineHeight: 1.6,
          }}
        >
          {feedback}
        </p>
      )}
    </section>
  );
}
