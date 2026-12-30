import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "../api/client";
import {
  confirmCognitoPasswordReset,
  requestCognitoPasswordReset,
  signInCognitoSrp,
} from "../auth/cognito";
import type {
  AppMode,
  SuccessionMember,
  WorkspacePresetId,
  WorkspacePresetSummary,
} from "../types/api";

interface SignInPageProps {
  mode: AppMode;
  onSignedIn: () => Promise<void>;
}

function Avatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className="avatar" aria-hidden="true">
      {initials}
    </span>
  );
}

export function SignInPage({ mode, onSignedIn }: SignInPageProps) {
  const isLocalDev = !import.meta.env.PROD && mode === "local";
  const [accounts, setAccounts] = useState<SuccessionMember[]>([]);
  const [presets, setPresets] = useState<WorkspacePresetSummary[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetMode, setResetMode] = useState<"none" | "request" | "confirm">("none");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [legalView, setLegalView] = useState<"none" | "terms" | "privacy">("none");
  const [loading, setLoading] = useState(isLocalDev);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!isLocalDev) return;
      try {
        const [accRes, presetRes] = await Promise.all([
          apiClient.listLocalAccounts(),
          apiClient.listLocalPresets(),
        ]);
        if (active) {
          setAccounts(accRes.accounts);
          setPresets(presetRes.presets);
          setActiveOrgId(presetRes.active_organisation_id);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load local accounts."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [isLocalDev]);

  async function handleSelectWorkspace(presetId: WorkspacePresetId) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiClient.switchLocalPreset(presetId);
      if (Array.isArray(res.accounts)) {
        setAccounts(res.accounts);
      } else {
        const refreshed = await apiClient.listLocalAccounts();
        setAccounts(Array.isArray(refreshed.accounts) ? refreshed.accounts : []);
      }
      if (res.workspace?.organisation_id) {
        setActiveOrgId(res.workspace.organisation_id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not switch workspace."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLocalLogin(memberId: string) {
    setError(null);
    setSubmitting(true);
    try {
      await apiClient.localLogin(memberId);
      await onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Local sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCognitoLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await signInCognitoSrp(email, password);
      await onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cognito sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await requestCognitoPasswordReset(email);
      setResetMode("confirm");
      setNotice("Verification code sent to your email.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await confirmCognitoPasswordReset(email, resetCode, newPassword);
      setResetMode("none");
      setResetCode("");
      setNewPassword("");
      setNotice("Password updated. Sign in with your new password.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset confirmation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="signin-wrap">
      <div className="signin-shell">
        <aside className="signin-brand-pane">
          <div className="brand">
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" fill="none">
              <rect width="32" height="32" rx="7" fill="#0f766e" />
              <path
                d="M16 16l-4.2-4.8C7.5 6.4 3 18.8 10 21.8q2.8 1.2 5.4-2l6.2-7.8"
                stroke="#99f6e4"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M16 16l4.2 4.8c4.3 4.8 8.8-7.6 1.8-10.6q-2.8-1.2-5.4 2l-4.8 6"
                stroke="#ffffff"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
            Continuity<span>OS</span>
          </div>

          <svg
            className="signin-motif"
            viewBox="0 0 260 150"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="94" cy="75" r="56" stroke="#1e4d54" strokeWidth="1.2" />
            <circle cx="158" cy="75" r="56" stroke="#1b4349" strokeWidth="1.2" strokeDasharray="4 4" />
            <path d="M48 75h164" stroke="#193c42" strokeWidth="1" />
            <path d="M94 34c24 0 42 18 64 41" stroke="#2dd4bf" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M94 116c24 0 42-18 64-41" stroke="#0f766e" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="94" cy="34" r="5" fill="#5eead4" />
            <circle cx="94" cy="116" r="5" fill="#0f766e" stroke="#2dd4bf" strokeWidth="1.5" />
            <circle cx="158" cy="75" r="6.5" fill="#0d1b1e" stroke="#c26b1b" strokeWidth="2.5" />
          </svg>

          <p className="signin-quote">
            People graduate.
            <span>Knowledge shouldn&apos;t.</span>
          </p>
        </aside>

        <section className="signin-form-pane">
          <h1>Sign in</h1>

          {error && <div className="alert-error">{error}</div>}
          {notice && <div className="alert-success">{notice}</div>}

          {isLocalDev ? (
            loading ? (
              <div className="loading-panel">
                <div className="loading-bar" aria-hidden="true" />
                <p>Loading...</p>
              </div>
            ) : (
              <div className="identities">
                {presets.length > 0 && (
                  <select
                    aria-label="Workspace"
                    disabled={submitting}
                    value={
                      presets.find((p) => p.organisation_id === activeOrgId)
                        ?.preset_id ?? presets[0]?.preset_id
                    }
                    onChange={(e) =>
                      void handleSelectWorkspace(
                        e.target.value as WorkspacePresetId
                      )
                    }
                  >
                    {presets.map((p) => (
                      <option key={p.preset_id} value={p.preset_id}>
                        {p.organisation_name}
                      </option>
                    ))}
                  </select>
                )}
                {accounts.map((acc) => (
                  <button
                    key={acc.member_id}
                    type="button"
                    className="demo-account-btn"
                    disabled={submitting}
                    onClick={() => void handleLocalLogin(acc.member_id)}
                  >
                    <Avatar name={acc.name} />
                    <strong className="demo-account-name">{acc.name}</strong>
                    <svg
                      className="demo-account-arrow"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </button>
                ))}
              </div>
            )
          ) : resetMode === "request" ? (
            <form onSubmit={handleRequestReset} className="form-grid">
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>Account Email</small>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organisation.org"
                />
              </label>
              <button type="submit" disabled={submitting}>
                {submitting ? "Sending..." : "Send Reset Code"}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => setResetMode("none")}
              >
                Back to Sign in
              </button>
            </form>
          ) : resetMode === "confirm" ? (
            <form onSubmit={handleConfirmReset} className="form-grid">
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>Verification Code</small>
                <input
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                />
              </label>
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>New Password</small>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </label>
              <button type="submit" disabled={submitting}>
                {submitting ? "Updating..." : "Confirm New Password"}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => setResetMode("none")}
              >
                Cancel
              </button>
            </form>
          ) : (
            <form onSubmit={handleCognitoLogin} className="form-grid">
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>Email</small>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organisation.org"
                />
              </label>
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>Password</small>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button type="submit" disabled={submitting}>
                {submitting ? "Signing in..." : "Sign in"}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => setResetMode("request")}
              >
                Forgot password?
              </button>
            </form>
          )}

          <div style={{ marginTop: 18, display: "flex", gap: 14, flexWrap: "wrap" }}>
            <button
              type="button"
              className="quiet btn-sm"
              onClick={() => setLegalView(legalView === "terms" ? "none" : "terms")}
            >
              Terms of Service
            </button>
            <button
              type="button"
              className="quiet btn-sm"
              onClick={() => setLegalView(legalView === "privacy" ? "none" : "privacy")}
            >
              Privacy Policy
            </button>
          </div>
          {legalView === "terms" && (
            <div className="card" style={{ marginTop: 10 }}>
              <small>
                <strong>Terms of Service:</strong> Authorised organisational use only.
                Do not store credentials, private keys, or API secrets in handovers.
                All lifecycle events are logged for compliance auditability.
              </small>
            </div>
          )}
          {legalView === "privacy" && (
            <div className="card" style={{ marginTop: 10 }}>
              <small>
                <strong>Privacy Policy:</strong> ContinuityOS processes member
                names, work emails, and handover records strictly for succession
                continuity. No third-party ad trackers are used. Members can export
                or delete personal data in-app under Privacy &amp; Data Rights.
              </small>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
