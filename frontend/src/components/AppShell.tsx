import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import type {
  AppMode,
  SuccessionMember,
  WorkspaceDomain,
  WorkspaceMetadata,
} from "../types/api";

const DOMAIN_SUBLABEL: Record<WorkspaceDomain, string> = {
  engineering: "Bus-Factor & Runbooks",
  agency: "Client Transitions",
  compliance: "Compliance & Shift Ops",
  society: "Handover Vault",
};

interface AppShellProps {
  user: SuccessionMember & { userId: string };
  members: SuccessionMember[];
  workspace: WorkspaceMetadata;
  mode: AppMode;
  bedrockEnabled: boolean;
  onSwitchLocalUser?: (memberId: string) => void;
  onSignOut: () => void;
  children: ReactNode;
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

export function AppShell({
  user,
  members,
  workspace,
  mode,
  bedrockEnabled: _bedrockEnabled,
  onSwitchLocalUser,
  onSignOut,
  children,
}: AppShellProps) {
  const [expanded, setExpanded] = useState(false);
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link${isActive ? " active" : ""}`;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-head">
          <div className="brand">
            <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true" fill="none">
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
          <button
            type="button"
            className="secondary menu-btn"
            aria-label="Toggle navigation"
            aria-controls="side-menu"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d={expanded ? "M5 5l14 14M5 19 19 5" : "M3 6h18M3 12h18M3 18h18"} />
            </svg>
          </button>
        </div>

        <div id="side-menu" className={expanded ? "expanded" : ""}>
          <h2 className="nav-section">Workspace</h2>
          <nav className="nav-list" aria-label="Main navigation" onClick={() => setExpanded(false)}>
            <NavLink to="/" end className={navClass}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19V9m6 10V4m6 15v-6m5 6H2" />
              </svg>
              Knowledge Debt
            </NavLink>
            <NavLink to="/vault" className={navClass}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 7V5a1 1 0 0 1 1-1h6l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7z M2 10h20" />
              </svg>
              Knowledge Vault
            </NavLink>
            <NavLink to="/handovers/new" className={navClass}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              New Handover
            </NavLink>
          </nav>

          <h2 className="nav-section">Planning</h2>
          <nav className="nav-list" aria-label="Simulation navigation" onClick={() => setExpanded(false)}>
            <NavLink to="/simulator" className={navClass}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 9l10-5 10 5-10 5z M6 11v6q6 5 12 0v-6" />
              </svg>
              Impact Simulator
            </NavLink>
            <NavLink to="/setup" className={navClass}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m15.4-6.4-2.1 2.1M7.7 16.3l-2.1 2.1m0-12.8 2.1 2.1m8.6 8.6 2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
              </svg>
              Workspace Setup
            </NavLink>
          </nav>

          <div className="side-footer">
            <div className="tagline-note">
              People graduate.<br />Knowledge shouldn&apos;t.
            </div>
            <button
              type="button"
              className="side-action-btn"
              onClick={onSignOut}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3H4v18h6m5-14 5 5-5 5M8 12h12" />
              </svg>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-org">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0m4-3a3.5 3.5 0 0 1 0 7m2 3q4 1 4 7" />
            </svg>
            <span>{workspace.organisation_name}</span>
            <span className="topbar-divider" aria-hidden="true" />
            <span className="topbar-sub">{DOMAIN_SUBLABEL[workspace.domain]}</span>
          </div>

          {!import.meta.env.PROD && mode === "local" && onSwitchLocalUser ? (
            <label className="profile-menu">
              <Avatar name={user.name} />
              <span>
                <strong>{user.name}</strong>
                <small>{user.role_title}</small>
              </span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
              <select
                aria-label="Switch member in current workspace"
                value={user.member_id}
                onChange={(e) => onSwitchLocalUser(e.target.value)}
              >
                {members
                  .filter((m) => m.organisation_id === workspace.organisation_id)
                  .map((m) => (
                    <option key={m.member_id} value={m.member_id}>
                      {m.name} ({m.designation})
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <div className="profile-menu">
              <Avatar name={user.name} />
              <span>
                <strong>{user.name}</strong>
                <small>{user.role_title}</small>
              </span>
            </div>
          )}
        </header>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
