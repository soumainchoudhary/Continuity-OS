import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "../api/client";
import { KnowledgeDebtPanel } from "../features/knowledge-debt/KnowledgeDebtPanel";
import type { KnowledgeRequirementView, ReadinessReport } from "../types/api";

export function DashboardPage({
  currentUserDesignation = "coordinator",
}: {
  currentUserDesignation?: "outgoing" | "incoming" | "coordinator";
}) {
  const navigate = useNavigate();
  const [report, setReport] = useState<ReadinessReport | null>(null);
  const [requirements, setRequirements] = useState<KnowledgeRequirementView[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [rep, reqs] = await Promise.all([
          apiClient.getReadiness(),
          apiClient.getRequirements(),
        ]);
        if (active) {
          setReport(rep);
          setRequirements(reqs);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load Knowledge Debt metrics."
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
  }, []);

  if (loading) {
    return (
      <div className="card loading-panel">
        <div className="loading-bar" aria-hidden="true" />
        <p>Loading...</p>
      </div>
    );
  }
  if (error || !report) {
    return (
      <div className="alert-error">
        {error ?? "Knowledge Debt dashboard unavailable."}
      </div>
    );
  }

  async function handleExportAudit(format: "json" | "csv" = "csv") {
    setError(null);
    try {
      const audit = await apiClient.getAuditExport();
      let content: string;
      let mime: string;
      if (format === "csv") {
        const esc = (v: unknown) => {
          const raw = String(v ?? "");
          const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
          return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
        };
        const lines = [
          [
            "Requirement ID",
            "Requirement",
            "Department",
            "Weight",
            "Critical",
            "SLA Days",
            "Status",
            "Last Acknowledged",
            "Expires At",
            "Stale",
            "Handover ID",
          ].join(","),
          ...audit.requirements.map((r) =>
            [
              r.requirement_id,
              r.title,
              r.department_name,
              r.weight,
              r.critical,
              r.review_interval_days ?? "",
              r.status,
              r.last_acknowledged_at ?? "",
              r.expires_at ?? "",
              r.is_stale,
              r.resolved_handover_id ?? "",
            ]
              .map(esc)
              .join(",")
          ),
        ];
        content = lines.join("\n");
        mime = "text/csv;charset=utf-8";
      } else {
        content = JSON.stringify(audit, null, 2);
        mime = "application/json";
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${audit.organisation_id}-audit-${audit.generated_at.slice(0, 10)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to export audit report."
      );
    }
  }

  return (
    <KnowledgeDebtPanel
      report={report}
      requirements={requirements}
      onOpenHandover={(id) => navigate(`/handovers/${encodeURIComponent(id)}`)}
      onCreateForRequirement={(deptId, reqId, renewFromId) =>
        navigate(
          `/handovers/new?departmentId=${encodeURIComponent(deptId)}&requirementId=${encodeURIComponent(reqId)}${renewFromId ? `&renewFrom=${encodeURIComponent(renewFromId)}` : ""}`
        )
      }
      onOpenSimulator={() => navigate("/simulator")}
      onExportAudit={
        currentUserDesignation === "coordinator"
          ? (fmt) => void handleExportAudit(fmt)
          : undefined
      }
    />
  );
}
