import { useState } from "react";
import { apiClient } from "../api/client";

export function TermsPage() {
  return (
    <div className="stack">
      <h1>Terms of Service</h1>
      <div className="card stack">
        <p>
          ContinuityOS is an institutional knowledge transfer, operational
          continuity, and compliance verification platform. Access is restricted
          to authorized organisation members provisioned by your workspace
          coordinator.
        </p>
        <h3>Acceptable Use &amp; Secrets Policy</h3>
        <p>
          Users must not store raw credentials, private keys, API tokens, or
          passwords inside handover notes, AI exit interviews, or attachments.
          Automated secret scanning blocks and rejects detected credentials.
        </p>
        <h3>Audit &amp; Compliance Records</h3>
        <p>
          Handover state transitions (creation, sharing, acknowledgement,
          coordinator approval, and archival) are recorded in an immutable
          activity log for organisational compliance and auditability.
        </p>
      </div>
    </div>
  );
}

export function PrivacyPage({ onErased }: { onErased?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleExportMyData() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiClient.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `continuityos-personal-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice("Personal data export downloaded.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEraseAccount() {
    setBusy(true);
    setError(null);
    try {
      await apiClient.eraseMyData();
      if (onErased) {
        await onErased();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account erasure failed.");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h1>Privacy &amp; Data Rights</h1>
      {error && <div className="alert-error">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      <div className="card stack">
        <h3>Data Collection &amp; Storage</h3>
        <p>
          ContinuityOS processes your name, work email, role designation, and
          authored handover records solely to provide organisational
          knowledge transfer and continuity verification. Session tokens are
          stored strictly for authentication; no third-party advertising
          trackers or analytics cookies are used.
        </p>
        <h3>Your Rights (GDPR / CCPA)</h3>
        <p>
          You may export a copy of your member profile and handovers, or
          request erasure/anonymization of your personal profile data at any
          time.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void handleExportMyData()}
          >
            Download My Data (JSON)
          </button>
          {!confirming ? (
            <button
              type="button"
              className="outline-accent"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Delete My Account Data
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEraseAccount()}
              >
                {busy ? "Anonymising..." : "Confirm Permanent Erasure"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
