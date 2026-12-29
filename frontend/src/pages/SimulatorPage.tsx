import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "../api/client";
import { GraduationSimulatorPanel } from "../features/graduation-simulator/GraduationSimulatorPanel";
import type { SimulatorContextResponse } from "../types/api";

export function SimulatorPage() {
  const navigate = useNavigate();
  const [context, setContext] = useState<SimulatorContextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const ctx = await apiClient.getSimulatorContext();
        if (active) setContext(ctx);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load simulator context."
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
        <p>Loading Graduation Impact Simulator...</p>
      </div>
    );
  }
  if (error || !context) {
    return (
      <div className="alert-error">
        {error ?? "Graduation Impact Simulator unavailable."}
      </div>
    );
  }

  return (
    <GraduationSimulatorPanel
      context={context}
      onRunSimulation={(req) => apiClient.runGraduationSimulation(req)}
      onOpenHandover={(id) => navigate(`/handovers/${encodeURIComponent(id)}`)}
      onCreateForRequirement={(deptId, reqId, renewFromId) =>
        navigate(
          `/handovers/new?departmentId=${encodeURIComponent(deptId)}&requirementId=${encodeURIComponent(reqId)}${renewFromId ? `&renewFrom=${encodeURIComponent(renewFromId)}` : ""}`
        )
      }
    />
  );
}
