import { useState } from "react";
import type {
  SimulationRequest,
  SimulationResult,
  SimulatorContextResponse,
} from "../../types/api";

interface GraduationSimulatorPanelProps {
  context: SimulatorContextResponse;
  onRunSimulation: (req: SimulationRequest) => Promise<SimulationResult>;
  onOpenHandover: (handoverId: string) => void;
  onCreateForRequirement: (
    departmentId: string,
    requirementId: string,
    renewFromHandoverId?: string
  ) => void;
}

export function GraduationSimulatorPanel({
  context,
  onRunSimulation,
  onOpenHandover,
  onCreateForRequirement,
}: GraduationSimulatorPanelProps) {
  const defaultSelectedIds = context.members[0]?.member_id
    ? [context.members[0].member_id]
    : [];
  const [selectedIds, setSelectedIds] = useState<string[]>(defaultSelectedIds);
  const visibleSelectedIds = selectedIds.filter((id) =>
    context.members.some((m) => m.member_id === id)
  );
  const [departmentId, setDepartmentId] = useState("");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleMember(id: string) {
    setResult(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleRun() {
    setRunning(true);
    setError(null);
    try {
      const sim = await onRunSimulation({
        departing_member_ids: visibleSelectedIds,
        department_id: departmentId || undefined,
      });
      setResult(sim);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setRunning(false);
    }
  }

  function handleReset() {
    setSelectedIds(defaultSelectedIds);
    setDepartmentId("");
    setResult(null);
    setError(null);
  }

  const delta = result
    ? result.projected_operational_readiness - result.current_operational_readiness
    : 0;

  return (
    <div className="stack">
      <h1>Continuity &amp; Impact Simulator</h1>

      {error && <div className="alert-error">{error}</div>}

      <div className="card stack">
        <div>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <span className="eyebrow" style={{ marginBottom: 0 }}>
              Departing Members
            </span>
            <small>{visibleSelectedIds.length} selected</small>
          </div>
          <div className="checkbox-grid">
            {context.members.map((m) => {
              const checked = visibleSelectedIds.includes(m.member_id);
              return (
                <label
                  key={m.member_id}
                  className="check-card"
                  data-selected={checked}
                >
                  <input
                    type="checkbox"
                    disabled={running}
                    checked={checked}
                    onChange={() => toggleMember(m.member_id)}
                  />
                  <div>
                    <strong>{m.name}</strong>
                    <div>
                      <small>{m.role_title}</small>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div
          className="row-between"
          style={{ paddingTop: 14, borderTop: "1px solid var(--border)" }}
        >
          <label style={{ minWidth: 220 }}>
            <small style={{ display: "block", marginBottom: 4 }}>Department Scope</small>
            <select
              disabled={running}
              value={departmentId}
              onChange={(e) => {
                setResult(null);
                setDepartmentId(e.target.value);
              }}
            >
              <option value="">Entire Organisation</option>
              {context.departments.map((d) => (
                <option key={d.department_id} value={d.department_id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: "flex", gap: 8, alignSelf: "flex-end" }}>
            <button type="button" disabled={running} onClick={handleRun}>
              {running ? "Running Simulation..." : "Run Simulation"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={running}
              onClick={handleReset}
            >
              Reset Scenario
            </button>
          </div>
        </div>
      </div>

      {!result && !running && (
        <div className="card loading-panel">
          <p>No simulation run yet.</p>
        </div>
      )}

      {result && (
        <div className="stack">
          <div className="metric-strip">
            <div className="metric-cell">
              <div className="metric-label">Current Continuity</div>
              <div className="kpi-value">
                {result.current_operational_readiness}%
              </div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Post-Departure</span>
                <span className="badge">
                  {delta === 0
                    ? "No change"
                    : `${delta > 0 ? "+" : ""}${delta}%`}
                </span>
              </div>
              <div
                className="kpi-value"
                style={{
                  color:
                    result.projected_operational_readiness < 50
                      ? "var(--critical)"
                      : result.projected_operational_readiness < 80
                        ? "var(--warning)"
                        : "var(--success)",
                }}
              >
                {result.projected_operational_readiness}%
              </div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">Knowledge Coverage</div>
              <div className="kpi-value" style={{ color: "var(--accent)" }}>
                {result.projected_knowledge_readiness !== null
                  ? `${result.projected_knowledge_readiness}%`
                  : "N/A"}
              </div>
              <small>
                {result.survived_acknowledged_count} acknowledged
              </small>
            </div>

            <div className="metric-cell">
              <div className="metric-label">Unassigned Roles</div>
              <div className="kpi-value" style={{ color: "var(--critical)" }}>
                {result.unassigned_responsibilities.length}
              </div>
              <small>
                {result.unacknowledged_transfers.length} pending transfers
              </small>
            </div>
          </div>

          <div className="card stack">
            <div className="card-header" style={{ marginBottom: 0, paddingBottom: 12 }}>
              <h2>
                Affected Processes ({result.affected_processes.length})
              </h2>
            </div>
            <div className="stack">
              {result.affected_processes.map((proc) => (
                <div
                  key={proc.process_id}
                  className="process-card"
                  data-at-risk={proc.at_risk}
                >
                  <div className="row-between">
                    <div>
                      <strong style={{ fontSize: "0.95rem" }}>{proc.process_name}</strong>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "6px 12px",
                          marginTop: 5,
                          alignItems: "center",
                        }}
                      >
                        <span className="badge">{proc.department_name}</span>
                        <small>
                          Owner: <strong>{proc.responsible_member_name}</strong>
                        </small>
                        <small>
                          Successor:{" "}
                          <strong>
                            {proc.assigned_successor_name ?? "None assigned"}
                          </strong>
                        </small>
                      </div>
                    </div>
                    <span
                      className="badge"
                      data-risk={proc.at_risk ? proc.severity : "ready"}
                    >
                      {proc.at_risk
                        ? `At Risk (${proc.severity})`
                        : "Continuity Safe"}
                    </span>
                  </div>

                  {proc.reasons.length > 0 && (
                    <ul className="reason-well">
                      {proc.reasons.map((r, i) => (
                        <li key={i}>
                          <span className="reason-code">
                            {r.code.replaceAll("_", " ")}
                          </span>
                          <span>{r.explanation}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {proc.recommended_tasks.length > 0 && (
                    <div className="process-actions">
                      {proc.recommended_tasks.map((t, i) =>
                        t.handover_id ? (
                          <button
                            key={i}
                            type="button"
                            className="secondary btn-sm"
                            onClick={() => onOpenHandover(t.handover_id!)}
                          >
                            {t.title}
                          </button>
                        ) : t.requirement_id ? (
                          <button
                            key={i}
                            type="button"
                            className="btn-sm"
                            onClick={() =>
                              onCreateForRequirement(
                                proc.department_id,
                                t.requirement_id!
                              )
                            }
                          >
                            {t.title}
                          </button>
                        ) : (
                          <span key={i} className="advisory-chip">
                            {t.title}
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {result.missing_knowledge_dependencies.length > 0 && (
            <div className="card list-panel">
              <div className="list-panel-head">
                <h2>
                  Missing or Unacknowledged Dependencies (
                  {result.missing_knowledge_dependencies.length})
                </h2>
              </div>
              <ul className="divided-list">
                {result.missing_knowledge_dependencies.map((dep) => (
                  <li key={dep.requirement_id} className="divided-row">
                    <div>
                      <strong>{dep.title}</strong>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 8,
                          marginTop: 4,
                          alignItems: "center",
                        }}
                      >
                        <small>{dep.department_name}</small>
                        <small>&middot;</small>
                        <small>{dep.weight} pts</small>
                        <span className="badge" data-status={dep.status}>
                          {dep.status}
                        </span>
                      </div>
                    </div>
                    {(dep.status === "Missing" || dep.status === "Stale") && (
                      <button
                        type="button"
                        className="secondary btn-sm"
                        onClick={() =>
                          onCreateForRequirement(
                            dep.department_id,
                            dep.requirement_id,
                            dep.resolved_handover_id ?? undefined
                          )
                        }
                      >
                        {dep.status === "Stale" ? "Renew" : "Create Handover"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
