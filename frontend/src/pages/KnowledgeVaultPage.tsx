import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type { Handover, SuccessionMember } from "../types/api";

export function KnowledgeVaultPage({
  members,
  currentUserDesignation = "outgoing",
}: {
  members: SuccessionMember[];
  currentUserDesignation?: SuccessionMember["designation"];
}) {
  const isCoordinator = currentUserDesignation === "coordinator";
  const [tab, setTab] = useState<"incoming" | "outgoing" | "audit">("incoming");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const memberName = (id: string) =>
    members.find((m) => m.member_id === id || m.cognito_sub === id)?.name ?? id;

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const list = await apiClient.listHandovers(tab);
        if (active) setHandovers(list);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to list handovers."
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
  }, [tab]);

  const filtered = handovers.filter((h) => {
    if (statusFilter && h.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${h.title} ${h.description} ${h.category ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="stack">
      <div className="row-between">
        <h1>Knowledge Vault</h1>
        <Link to="/handovers/new">
          <button type="button">+ New Handover</button>
        </Link>
      </div>

      <div className="card list-panel">
        <div className="list-panel-head">
          <div className="tabs-well" role="group" aria-label="Handover view">
            <button
              type="button"
              aria-pressed={tab === "incoming"}
              onClick={() => setTab("incoming")}
            >
              Incoming
            </button>
            <button
              type="button"
              aria-pressed={tab === "outgoing"}
              onClick={() => setTab("outgoing")}
            >
              Outgoing
            </button>
            {isCoordinator && (
              <button
                type="button"
                aria-pressed={tab === "audit"}
                onClick={() => setTab("audit")}
              >
                Pending Approval
              </button>
            )}
          </div>

          <div className="vault-filters">
            <input
              type="text"
              placeholder="Search handovers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 200 }}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ width: 155 }}
            >
              <option value="">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Shared">Shared</option>
              <option value="Acknowledged">Acknowledged</option>
              <option value="Archived">Archived</option>
            </select>
          </div>
        </div>

        {error && <div style={{ padding: 16 }}><div className="alert-error">{error}</div></div>}
        {loading ? (
          <div className="loading-panel">
            <div className="loading-bar" aria-hidden="true" />
            <p>Loading {tab} handovers...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="loading-panel">
            <p>No {tab} handovers match the current filter.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Handover</th>
                  <th>Category</th>
                  <th>{tab === "outgoing" ? "Successor" : "Sender"}</th>
                  <th>{tab === "audit" ? "Sign-Off" : "Status"}</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((h) => (
                  <tr key={h.handover_id}>
                    <td>
                      <Link
                        to={`/handovers/${encodeURIComponent(h.handover_id)}`}
                        style={{ fontWeight: 600, color: "var(--accent)" }}
                      >
                        {h.title || "(Untitled draft)"}
                      </Link>
                      <div>
                        <small>{h.description}</small>
                      </div>
                    </td>
                    <td className="cell-nowrap">{h.category ?? "General"}</td>
                    <td className="cell-nowrap">
                      {tab === "outgoing"
                        ? h.recipient_user_ids.map(memberName).join(", ") ||
                          "Unassigned"
                        : memberName(h.sender_user_id)}
                    </td>
                    <td className="cell-nowrap">
                      {tab === "audit" ? (
                        <span
                          className="badge"
                          data-status={
                            h.coordinator_approved_at
                              ? "Acknowledged"
                              : "Pending Approval"
                          }
                        >
                          {h.coordinator_approved_at
                            ? "Approved"
                            : "Needs Approval"}
                        </span>
                      ) : (
                        <span className="badge" data-status={h.status}>
                          {h.status}
                        </span>
                      )}
                    </td>
                    <td className="cell-nowrap">
                      {new Date(h.updated_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
