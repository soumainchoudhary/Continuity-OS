import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "../api/client";
import { signInCognitoSrp } from "../auth/cognito";
import type { AppMode, SuccessionMember } from "../types/api";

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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(isLocalDev);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!isLocalDev) return;
      try {
        const res = await apiClient.listLocalAccounts();
        if (active) setAccounts(res.accounts);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load local demo accounts."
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

  return (
    <main className="signin-wrap">
      <section className="signin-panel">
        <div className="row-between">
          <div className="brand">
            <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true" fill="none">
              <rect width="32" height="32" rx="7" fill="#2353d4" />
              <path
                d="M16 16l-4.2-4.8C7.5 6.4 3 18.8 10 21.8q2.8 1.2 5.4-2l6.2-7.8"
                stroke="#bfdbfe"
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
          <small>Handover Vault</small>
        </div>

        {error && <div className="alert-error">{error}</div>}

        {isLocalDev ? (
          <>
            <div>
              <h1>Sign in to workspace</h1>
              <p style={{ marginTop: 4 }}>
                Choose a member account for Aster Robotics Society.
              </p>
            </div>
            {loading ? (
              <div className="loading-panel">
                <div className="loading-bar" aria-hidden="true" />
                <p>Loading accounts...</p>
              </div>
            ) : (
              <div className="identities">
                {accounts.map((acc) => (
                  <button
                    key={acc.member_id}
                    type="button"
                    className="demo-account-btn"
                    disabled={submitting}
                    onClick={() => void handleLocalLogin(acc.member_id)}
                  >
                    <Avatar name={acc.name} />
                    <span className="demo-account-meta">
                      <strong>{acc.name}</strong>
                      <small>{acc.role_title}</small>
                    </span>
                    <span className="badge">{acc.designation}</span>
                  </button>
                ))}
              </div>
            )}
            <small>People graduate. Knowledge shouldn&apos;t.</small>
          </>
        ) : (
          <>
            <div>
              <h1>Sign in to ContinuityOS</h1>
              <p style={{ marginTop: 4 }}>
                Authenticate with your organisation Cognito credentials.
              </p>
            </div>
            <form onSubmit={handleCognitoLogin} className="form-grid">
              <label>
                <small style={{ display: "block", marginBottom: 4 }}>Email address</small>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="member@aster-robotics.example"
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
            </form>
          </>
        )}
      </section>
    </main>
  );
}
