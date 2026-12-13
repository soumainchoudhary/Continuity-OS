import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import type { AppMode, SuccessionMember } from "../types/api";

interface AppShellProps {
  user: SuccessionMember & { userId: string };
  members: SuccessionMember[];
  mode: AppMode;
  bedrockEnabled: boolean;
  onSwitchLocalUser?: (memberId: string) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  user,
  members,
  mode,
  bedrockEnabled,
  onSwitchLocalUser,
  onSignOut,
  children,
}: AppShellProps) {
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link${isActive ? " active" : ""}`;

  return (
    <div className="shell">
      <div className="mode-banner" data-mode={mode}>
        <span>
          {mode === "local" ? (
            <>
              <strong>Local Demonstration Mode:</strong> Fictional{" "}
              <em>Aster Robotics Society</em> dataset &amp;{" "}
              {bedrockEnabled
                ? "live Amazon Bedrock"
                : "deterministic mock AI (AWS mocked locally)"}
              .
            </>
          ) : (
            <>
              <strong>AWS Production Mode:</strong> Cognito SRP + API Gateway +
              Lambda + DynamoDB + S3 + Amazon Bedrock.
            </>
          )}
        </span>
        <span className="badge">{mode === "local" ? "APP_MODE=local" : "APP_MODE=aws"}</span>
      </div>

      <div className="shell-body">
        <aside className="sidebar">
          <div>
            <div className="brand">
              <svg width="26" height="26" viewBox="0 0 36 36" aria-hidden="true">
                <rect width="36" height="36" rx="9" fill="#2563EB" />
                <path
                  d="M25 11a10 10 0 1 0 0 14M25 17a5.5 5.5 0 1 0-2 5"
                  stroke="#fff"
                  strokeWidth="3"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
              ContinuityOS
            </div>
            <div className="tagline">People graduate. Knowledge shouldn&apos;t.</div>

            <nav className="nav-list" aria-label="Main navigation">
              <NavLink to="/" end className={navClass}>
                Knowledge Debt Dashboard
              </NavLink>
              <NavLink to="/vault" className={navClass}>
                Knowledge Vault
              </NavLink>
              <NavLink to="/handovers/new" className={navClass}>
                Create Handover &amp; Exit Interview
              </NavLink>
              <NavLink to="/simulator" className={navClass}>
                Graduation Impact Simulator
              </NavLink>
            </nav>
          </div>

          <div className="side-footer">
            <div>
              <strong style={{ fontSize: "0.9rem" }}>{user.name}</strong>
              <div style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                {user.role_title}
              </div>
            </div>
            {mode === "local" && onSwitchLocalUser && (
              <select
                aria-label="Switch demo account"
                value={user.member_id}
                onChange={(e) => onSwitchLocalUser(e.target.value)}
                style={{
                  background: "#1e293b",
                  color: "#ffffff",
                  borderColor: "#334155",
                  fontSize: "0.82rem",
                }}
              >
                {members.map((m) => (
                  <option key={m.member_id} value={m.member_id}>
                    {m.name} ({m.designation})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="secondary"
              style={{ width: "100%", fontSize: "0.82rem" }}
              onClick={onSignOut}
            >
              Sign Out
            </button>
          </div>
        </aside>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
