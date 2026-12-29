import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "../api/client";
import { KnowledgeDebtPanel } from "../features/knowledge-debt/KnowledgeDebtPanel";
import type { KnowledgeRequirementView, ReadinessReport } from "../types/api";

export function DashboardPage() {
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

  async function handleExportAudit() {
    const audit = await apiClient.getAuditExport();
    const blob = new Blob([JSON.stringify(audit, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${audit.organisation_id}-audit-${audit.generated_at.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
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
      onExportAudit={() => void handleExportAudit()}
    />
  );
}
