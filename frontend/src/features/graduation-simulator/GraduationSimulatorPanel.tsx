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
  onCreateForRequirement: (departmentId: string, requirementId: string) => void;
}

export function GraduationSimulatorPanel({
  context,
  onRunSimulation,
  onOpenHandover,
  onCreateForRequirement,
}: GraduationSimulatorPanelProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(["aster-lina"]);
  const [departmentId, setDepartmentId] = useState("");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleMember(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleRun() {
    setRunning(true);
    setError(null);
    try {
      const sim = await onRunSimulation({
        departing_member_ids: selectedIds,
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
    setSelectedIds(["aster-lina"]);
    setDepartmentId("");
    setResult(null);
    setError(null);
  }

  return (
    <div className="stack">
      <div>
        <span className="eyebrow">{context.organisation_name}</span>
        <h1>Graduation Impact Simulator</h1>
        <p>
          Deterministic scenario analysis over stored operational processes,
          knowledge dependencies, and successor assignments. Read-only: does not
          modify handover records.
        </p>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <div className="card stack">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            1. Select Departing Leaders / Members
          </div>
          <div className="checkbox-grid">
            {context.members.map((m) => (
              <label key={m.member_id} className="check-card">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(m.member_id)}
                  onChange={() => toggleMember(m.member_id)}
                />
                <div>
                  <strong>{m.name}</strong>
                  <div>
                    <small>{m.role_title}</small>
                  </div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="row-between">
          <label style={{ minWidth: 220 }}>
            <small>Scope (Optional)</small>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">Entire Organisation</option>
              {context.departments.map((d) => (
                <option key={d.department_id} value={d.department_id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" disabled={running} onClick={handleRun}>
              {running ? "Running Simulation..." : "Run Simulation"}
            </button>
            <button type="button" className="secondary" onClick={handleReset}>
              Reset Scenario
            </button>
          </div>
        </div>
      </div>

      {result && (
        <div className="stack">
          <div className="grid-kpis">
            <div className="card">
              <div className="eyebrow">Current Process Continuity</div>
              <div className="kpi-value">
                {result.current_operational_readiness}%
              </div>
              <small>Before selected departures</small>
            </div>
            <div className="card">
              <div className="eyebrow">Post-Departure Continuity</div>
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
              <small>
                After {result.departing_member_ids.length} departure(s)
              </small>
            </div>
            <div className="card">
              <div className="eyebrow">Stored Knowledge Coverage</div>
              <div className="kpi-value" style={{ color: "var(--accent)" }}>
                {result.projected_knowledge_readiness !== null
                  ? `${result.projected_knowledge_readiness}%`
                  : "N/A"}
              </div>
              <small>
                {result.survived_acknowledged_count} acknowledged item(s)
                survive
              </small>
            </div>
            <div className="card">
              <div className="eyebrow">Unassigned Roles</div>
              <div className="kpi-value" style={{ color: "var(--critical)" }}>
                {result.unassigned_responsibilities.length}
              </div>
              <small>
                {result.unacknowledged_transfers.length} unacknowledged
                transfer(s)
              </small>
            </div>
          </div>

          <div className="card stack">
            <h2>
              Affected Operational Processes ({result.affected_processes.length})
            </h2>
            {result.affected_processes.map((proc) => (
              <div
                key={proc.process_id}
                style={{
                  padding: 16,
                  borderRadius: 12,
                  border: `1px solid ${proc.at_risk ? "#fecaca" : "#bbf7d0"}`,
                  background: proc.at_risk ? "#fef2f2" : "#f0fdf4",
                }}
              >
                <div className="row-between">
                  <div>
                    <strong>{proc.process_name}</strong>{" "}
                    <small>
                      ({proc.department_name}) &middot; Owner:{" "}
                      {proc.responsible_member_name} &middot; Successor:{" "}
                      {proc.assigned_successor_name ?? "None assigned"}
                    </small>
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
                  <ul style={{ marginTop: 10, paddingLeft: 20 }}>
                    {proc.reasons.map((r, i) => (
                      <li key={i} style={{ fontSize: "0.88rem" }}>
                        <strong>[{r.code}]</strong> {r.explanation}
                      </li>
                    ))}
                  </ul>
                )}

                {proc.recommended_tasks.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      marginTop: 12,
                    }}
                  >
                    {proc.recommended_tasks.map((t, i) =>
                      t.handover_id ? (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onOpenHandover(t.handover_id!)}
                        >
                          {t.title}
                        </button>
                      ) : t.requirement_id ? (
                        <button
                          key={i}
                          type="button"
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
                        <span key={i} className="badge">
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
      )}
    </div>
  );
}
