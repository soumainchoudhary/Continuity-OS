import { useState } from "react";
import type {
  KnowledgeRequirementView,
  ReadinessReport,
  RiskLevel,
} from "../../types/api";

const RISK_LABEL: Record<RiskLevel, string> = {
  critical: "Critical (<40%)",
  high: "High Risk (40–59%)",
  moderate: "Moderate (60–79%)",
  ready: "Ready (>=80%)",
  not_configured: "Not Configured",
};

interface KnowledgeDebtPanelProps {
  report: ReadinessReport;
  requirements: KnowledgeRequirementView[];
  onOpenHandover: (handoverId: string) => void;
  onCreateForRequirement: (departmentId: string, requirementId: string) => void;
  onOpenSimulator: () => void;
}

export function KnowledgeDebtPanel({
  report,
  requirements,
  onOpenHandover,
  onCreateForRequirement,
  onOpenSimulator,
}: KnowledgeDebtPanelProps) {
  const [deptFilter, setDeptFilter] = useState("");

  const visibleReqs = deptFilter
    ? requirements.filter((r) => r.department_id === deptFilter)
    : requirements;

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <span className="eyebrow">{report.organisation_name}</span>
          <h1>Knowledge Debt &amp; Succession Readiness</h1>
          <p>
            Deterministic measurement backed by actual successor handover
            acknowledgements ({report.acknowledged_weight} / {report.total_weight}{" "}
            weight points).
          </p>
        </div>
        <button type="button" onClick={onOpenSimulator}>
          Run Graduation Simulator
        </button>
      </div>

      <div className="grid-kpis">
        <div className="card card-powder">
          <div className="eyebrow">Overall Readiness</div>
          <div className="kpi-value">
            {report.overall_readiness !== null
              ? `${report.overall_readiness}%`
              : "Not Configured"}
          </div>
          {report.overall_readiness !== null && (
            <div
              className="bar-track"
              role="progressbar"
              aria-valuenow={report.overall_readiness}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Overall Readiness"
            >
              <div
                className="bar-fill"
                data-risk={report.risk_level}
                style={{ width: `${report.overall_readiness}%` }}
              />
            </div>
          )}
          <span
            className="badge"
            data-risk={report.risk_level}
            style={{ marginTop: 10 }}
          >
            {RISK_LABEL[report.risk_level]}
          </span>
        </div>

        <div className="card card-peach">
          <div className="eyebrow">Knowledge Debt</div>
          <div className="kpi-value" style={{ color: "var(--peach-text)" }}>
            {report.knowledge_debt !== null
              ? `${report.knowledge_debt}%`
              : "N/A"}
          </div>
          <small>
            Unacknowledged operational burden ({report.acknowledged_weight}/
            {report.total_weight} pts acknowledged)
          </small>
        </div>

        <div className="card card-critical">
          <div className="eyebrow">Critical Gaps</div>
          <div className="kpi-value" style={{ color: "var(--critical)" }}>
            {report.missing_critical_requirements.length}
          </div>
          <small>Surfaced independently of aggregate score</small>
        </div>
      </div>

      <div className="formula-well">
        <strong>Formula:</strong> {report.formula}
      </div>

      <div className="card stack">
        <h2>Department Readiness Breakdown</h2>
        <div className="stack">
          {report.departments.map((dept) => (
            <div key={dept.department_id} className="dept-row">
              <div className="row-between">
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <strong>{dept.department_name}</strong>
                  <span className="badge" data-risk={dept.risk_level}>
                    {RISK_LABEL[dept.risk_level]}
                  </span>
                </div>
                <small style={{ fontWeight: 600, color: "var(--text-muted)" }}>
                  {dept.readiness_score !== null
                    ? `${dept.readiness_score}% Ready · ${dept.knowledge_debt}% Debt (${dept.acknowledged_weight}/${dept.total_weight} pts)`
                    : "Not Configured"}
                </small>
              </div>
              <div className="bar-track">
                <div
                  className="bar-fill"
                  data-risk={dept.risk_level}
                  style={{ width: `${dept.readiness_score ?? 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card stack">
        <h2>
          Unacknowledged Critical Knowledge Gaps (
          {report.missing_critical_requirements.length})
        </h2>
        {report.missing_critical_requirements.length === 0 ? (
          <p>All critical operational requirements are acknowledged.</p>
        ) : (
          <div className="stack">
            {report.missing_critical_requirements.map((req) => (
              <div key={req.requirement_id} className="gap-item">
                <div>
                  <strong>{req.title}</strong>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                    <small>{req.department_name}</small>
                    <small>&middot;</small>
                    <small>{req.weight} pts</small>
                    <span className="badge" data-status={req.status}>
                      {req.status}
                    </span>
                  </div>
                </div>
                {req.resolved_handover_id ? (
                  <button
                    type="button"
                    className="secondary btn-sm"
                    onClick={() => onOpenHandover(req.resolved_handover_id!)}
                  >
                    Review Handover
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-sm"
                    onClick={() =>
                      onCreateForRequirement(
                        req.department_id,
                        req.requirement_id
                      )
                    }
                  >
                    Create Handover
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="row-between">
          <h2>Required Knowledge Checklist ({visibleReqs.length})</h2>
          <select
            aria-label="Filter requirements by department"
            style={{ width: "auto", minWidth: 220 }}
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
          >
            <option value="">All Departments</option>
            {report.departments.map((d) => (
              <option key={d.department_id} value={d.department_id}>
                {d.department_name}
              </option>
            ))}
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Requirement</th>
                <th>Department</th>
                <th>Weight</th>
                <th>Critical</th>
                <th>State</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleReqs.map((req) => (
                <tr key={req.requirement_id}>
                  <td>
                    <strong>{req.title}</strong>
                    <div>
                      <small>{req.description}</small>
                    </div>
                  </td>
                  <td className="cell-nowrap">{req.department_name}</td>
                  <td className="cell-nowrap">{req.weight} pts</td>
                  <td className="cell-nowrap">
                    <span
                      className="badge"
                      data-status={req.critical ? "Draft" : "Archived"}
                    >
                      {req.critical ? "Critical" : "Standard"}
                    </span>
                  </td>
                  <td className="cell-nowrap">
                    <span className="badge" data-status={req.status}>
                      {req.status}
                    </span>
                  </td>
                  <td className="cell-nowrap">
                    {req.resolved_handover_id ? (
                      <button
                        type="button"
                        className="secondary btn-sm"
                        onClick={() => onOpenHandover(req.resolved_handover_id!)}
                      >
                        Open Handover
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="quiet btn-sm"
                        onClick={() =>
                          onCreateForRequirement(
                            req.department_id,
                            req.requirement_id
                          )
                        }
                      >
                        Create Handover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
