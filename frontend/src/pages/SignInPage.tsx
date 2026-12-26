import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "../api/client";
import { signInCognitoSrp } from "../auth/cognito";
import type { AppMode, SuccessionMember } from "../types/api";

interface SignInPageProps {
  mode: AppMode;
  onSignedIn: () => Promise<void>;
}

function Avatar({ name, index }: { name: string; index: number }) {
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className="avatar" data-tone={index % 3} aria-hidden="true">
      {initials}
    </span>
  );
}

function TransferIllustration() {
  return (
    <svg className="transfer-art" viewBox="0 0 480 290" fill="none" aria-hidden="true">
      <defs>
        <pattern id="os-points" width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="6" cy="6" r="1" fill="#385181" />
        </pattern>
        <path
          id="os-sheet"
          d="M122 96 Q112 90 122 84L222 27Q240 17 258 27L358 84Q368 90 358 96L258 153Q240 163 222 153Z"
        />
      </defs>
      <rect width="480" height="290" fill="url(#os-points)" />
      <g stroke="#6495d6" strokeWidth="1.5">
        <path
          d="M240 160 62 58m178 102L418 58M240 140 62 242m178-102 178 102M172 151H46m262 0h126"
          strokeDasharray="5 5"
        />
        {[
          [62, 58],
          [418, 58],
          [62, 242],
          [418, 242],
          [46, 151],
          [434, 151],
        ].map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="11" fill="#182442" />
            <circle cx={x} cy={y} r="4" fill={i % 2 === 0 ? "#9ccff7" : "#f8b899"} />
          </g>
        ))}
      </g>
      <use href="#os-sheet" y="116" fill="#172446" stroke="#3d67b8" strokeDasharray="5 4" />
      <use href="#os-sheet" y="76" fill="#2b55a8" stroke="#76b2f2" strokeWidth="2" />
      <use href="#os-sheet" y="38" fill="#4f88cf" stroke="#a6d4fa" strokeWidth="2" />
      <use href="#os-sheet" fill="#f4f0fb" />
      <g strokeLinecap="round" strokeWidth="7">
        <path d="m180 83 58-33" stroke="#3d79b8" />
        <path d="m202 94 69-39m-47 52 69-39m-47 52 36-20" stroke="#c3ddf9" />
      </g>
      <circle cx="331" cy="114" r="28" fill="#3d79b8" stroke="#fff" strokeWidth="4" />
      <path
        d="m319 114 8 8 16-17"
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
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
    <main className="signin-split">
      <div className="story">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true" fill="none" strokeWidth="5" strokeLinecap="round">
            <path stroke="#8cc2ee" d="M20 20 14 13C6 4-3 24 8 29q4 2 8-3l10-13" />
            <path stroke="#fff" d="m20 20 6 7c8 9 17-11 6-16q-4-2-8 3l-8 10" />
          </svg>
          Continuity<span>OS</span>
        </div>
        <div>
          <p className="story-headline">
            People graduate.
            <br />
            <span>Knowledge shouldn&apos;t.</span>
          </p>
          <TransferIllustration />
        </div>
        <span className="story-kicker">Handover Vault</span>
      </div>

      <div className="login-area">
        <section className="login-box">
          {error && <div className="alert-error">{error}</div>}

          {isLocalDev ? (
            <>
              <div>
                <span className="eyebrow">Aster Robotics Society</span>
                <h1>Choose your identity</h1>
                <p>Select a member workspace to review handovers and succession risk.</p>
              </div>
              {loading ? (
                <div className="card loading-panel">
                  <div className="loading-bar" aria-hidden="true" />
                  <p>Loading accounts...</p>
                </div>
              ) : (
                <div className="identities">
                  {accounts.map((acc, index) => (
                    <button
                      key={acc.member_id}
                      type="button"
                      className="demo-account-btn"
                      disabled={submitting}
                      onClick={() => void handleLocalLogin(acc.member_id)}
                    >
                      <Avatar name={acc.name} index={index + 1} />
                      <span className="demo-account-meta">
                        <strong>{acc.name}</strong>
                        <small>{acc.role_title}</small>
                      </span>
                      <span className="badge">{acc.designation}</span>
                    </button>
                  ))}
                </div>
              )}
              <small>Runs against local Express-compatible server with deterministic scoring.</small>
            </>
          ) : (
            <div className="card form-grid">
              <div>
                <span className="eyebrow">Amazon Cognito SRP</span>
                <h1>Sign in</h1>
                <p>Access your organisation&apos;s handovers and succession intelligence.</p>
              </div>
              <form onSubmit={handleCognitoLogin} className="form-grid">
                <label>
                  <small>Society Email</small>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="member@aster-robotics.example"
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
                  {submitting ? "Signing in..." : "Sign In"}
                </button>
              </form>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
