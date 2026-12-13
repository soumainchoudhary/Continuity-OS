import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "../api/client";
import { signInCognitoSrp } from "../auth/cognito";
import type { AppMode, SuccessionMember } from "../types/api";

interface SignInPageProps {
  mode: AppMode;
  onSignedIn: () => Promise<void>;
}

export function SignInPage({ mode, onSignedIn }: SignInPageProps) {
  const [accounts, setAccounts] = useState<SuccessionMember[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(mode === "local");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (mode !== "local") return;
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
  }, [mode]);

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
    <div className="signin-wrap">
      <main className="signin-card">
        <div>
          <span className="eyebrow">Track 7 &mdash; Handover Vault</span>
          <h1>ContinuityOS</h1>
          <p>
            Institutional Memory &amp; Succession Intelligence. People graduate.
            Knowledge shouldn&apos;t.
          </p>
        </div>

        {error && <div className="alert-error">{error}</div>}

        {mode === "local" ? (
          <div className="stack">
            <div className="alert-warn">
              <strong>Local Demonstration Mode:</strong> Select a fictional{" "}
              <em>Aster Robotics Society</em> profile below.
            </div>
            {loading ? (
              <p>Loading fictional accounts...</p>
            ) : (
              <div className="demo-account-grid">
                {accounts.map((acc) => (
                  <button
                    key={acc.member_id}
                    type="button"
                    className="demo-account-btn"
                    disabled={submitting}
                    onClick={() => void handleLocalLogin(acc.member_id)}
                  >
                    <strong>{acc.name}</strong>
                    <small>{acc.role_title}</small>
                    <span className="badge" style={{ marginTop: 4 }}>
                      {acc.designation}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleCognitoLogin} className="form-grid">
            <label>
              <small>Society Email</small>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@asterrobotics.example"
              />
            </label>
            <label>
              <small>Password</small>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" disabled={submitting}>
              {submitting ? "Signing in via Cognito..." : "Sign In"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
