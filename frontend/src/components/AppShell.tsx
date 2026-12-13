import { useState, type ReactNode } from "react";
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
            <svg width="32" height="32" viewBox="0 0 40 40" aria-hidden="true" fill="none" strokeWidth="5" strokeLinecap="round">
              <path stroke="#8cc2ee" d="M20 20 14 13C6 4-3 24 8 29q4 2 8-3l10-13" />
              <path stroke="#fff" d="m20 20 6 7c8 9 17-11 6-16q-4-2-8 3l-8 10" />
            </svg>
            Continuity<span>OS</span>
          </div>
          <button
            type="button"
            className="menu-btn side-action-btn"
            aria-label="Toggle navigation"
            aria-controls="side-menu"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d={expanded ? "M5 5l14 14M5 19 19 5" : "M3 6h18M3 12h18M3 18h18"} />
            </svg>
          </button>
        </div>

        <div id="side-menu" className={expanded ? "expanded" : ""}>
          <h2 className="nav-section">Workspace</h2>
          <nav className="nav-list" aria-label="Main navigation" onClick={() => setExpanded(false)}>
            <NavLink to="/" end className={navClass}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19V9m6 10V4m6 15v-6m5 6H2" />
              </svg>
              Knowledge Debt
            </NavLink>
            <NavLink to="/vault" className={navClass}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 7V5a1 1 0 0 1 1-1h6l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7z M2 10h20" />
              </svg>
              Knowledge Vault
            </NavLink>
            <NavLink to="/handovers/new" className={navClass}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8" />
              </svg>
              New Handover
            </NavLink>
          </nav>

          <h2 className="nav-section">Simulation</h2>
          <nav className="nav-list" aria-label="Simulation navigation" onClick={() => setExpanded(false)}>
            <NavLink to="/simulator" className={navClass}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 9l10-5 10 5-10 5z M6 11v6q6 5 12 0v-6M22 9v7" />
              </svg>
              Graduation Simulator
            </NavLink>
          </nav>

          <div className="side-footer">
            <div className="tagline-well">
              People graduate.<br />Knowledge shouldn&apos;t.
            </div>
            <button
              type="button"
              className="side-action-btn"
              onClick={onSignOut}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3H4v18h6m5-14 5 5-5 5M8 12h12" />
              </svg>
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="org-pill">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0m4-3a3.5 3.5 0 0 1 0 7m2 3q4 1 4 7" />
            </svg>
            Aster Robotics Society
          </div>

          {mode === "local" && onSwitchLocalUser ? (
            <label className="profile-pill">
              <Avatar name={user.name} />
              <span>
                <strong>{user.name}</strong>
                <small>{user.role_title}</small>
              </span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
              <select
                aria-label="Switch demo account"
                value={user.member_id}
                onChange={(e) => onSwitchLocalUser(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.member_id} value={m.member_id}>
                    {m.name} ({m.designation})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="profile-pill">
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
