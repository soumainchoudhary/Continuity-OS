import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "../api/client";
import type {
  Department,
  KnowledgeRequirementView,
  OperationalProcess,
  SuccessionMember,
  WorkspaceMetadata,
} from "../types/api";

interface WorkspaceSetupPageProps {
  currentUser: SuccessionMember & { userId: string };
  workspace: WorkspaceMetadata;
  onWorkspaceMutated: () => Promise<void>;
}

export function WorkspaceSetupPage({
  currentUser,
  workspace,
  onWorkspaceMutated,
}: WorkspaceSetupPageProps) {
  const isCoordinator = currentUser.designation === "coordinator";
  const [departments, setDepartments] = useState<Department[]>([]);
  const [members, setMembers] = useState<SuccessionMember[]>([]);
  const [requirements, setRequirements] = useState<KnowledgeRequirementView[]>(
    []
  );
  const [processes, setProcesses] = useState<OperationalProcess[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Forms
  const [deptName, setDeptName] = useState("");
  const [deptDesc, setDeptDesc] = useState("");

  const [memName, setMemName] = useState("");
  const [memEmail, setMemEmail] = useState("");
  const [memRole, setMemRole] = useState("");
  const [memDept, setMemDept] = useState("");
  const [memDesignation, setMemDesignation] = useState<
    "outgoing" | "incoming" | "coordinator"
  >("incoming");

  const [reqTitle, setReqTitle] = useState("");
  const [reqDept, setReqDept] = useState("");
  const [reqWeight, setReqWeight] = useState("25");
  const [reqSlaDays, setReqSlaDays] = useState("90");
  const [reqCritical, setReqCritical] = useState(true);
  const [reqDualSignOff, setReqDualSignOff] = useState(false);

  const [procName, setProcName] = useState("");
  const [procDept, setProcDept] = useState("");
  const [procOwner, setProcOwner] = useState("");
  const [procSuccessor, setProcSuccessor] = useState("");
  const [procReqIds, setProcReqIds] = useState<string[]>([]);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [ctx, reqs] = await Promise.all([
        apiClient.getSimulatorContext(),
        apiClient.getRequirements(),
      ]);
      setDepartments(ctx.departments);
      setMembers(ctx.members);
      setProcesses(ctx.processes);
      setRequirements(reqs);

      const firstDept = ctx.departments[0]?.department_id ?? "";
      const firstMember = ctx.members[0]?.member_id ?? "";
      if (!memDept && firstDept) setMemDept(firstDept);
      if (!reqDept && firstDept) setReqDept(firstDept);
      if (!procDept && firstDept) setProcDept(firstDept);
      if (!procOwner && firstMember) setProcOwner(firstMember);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load workspace config."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [workspace.organisation_id]);

  async function handleAddDepartment(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.upsertDepartment({
        name: deptName,
        description: deptDesc,
      });
      setDeptName("");
      setDeptDesc("");
      setNotice(`Saved unit "${created.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save unit.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.upsertMember({
        name: memName,
        email: memEmail,
        role_title: memRole,
        designation: memDesignation,
        department_id: memDept,
      });
      setMemName("");
      setMemEmail("");
      setMemRole("");
      setNotice(`Added member "${created.name}".`);
      await Promise.all([loadAll(), onWorkspaceMutated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add member.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddRequirement(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const sla = reqSlaDays.trim() ? Number(reqSlaDays) : null;
      const created = await apiClient.upsertRequirement({
        title: reqTitle,
        description: "",
        department_id: reqDept,
        weight: Number(reqWeight),
        critical: reqCritical,
        review_interval_days: sla,
        requires_coordinator_approval: reqDualSignOff,
      });
      setReqTitle("");
      setNotice(`Added requirement "${created.title}".`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save requirement."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAddProcess(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.upsertProcess({
        name: procName,
        description: "",
        department_id: procDept,
        responsible_member_id: procOwner,
        assigned_successor_id: procSuccessor || null,
        required_requirement_ids: procReqIds,
      });
      setProcName("");
      setProcReqIds([]);
      setNotice(`Saved process "${created.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save process.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignProcessSuccessor(
    proc: OperationalProcess,
    successorId: string
  ) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.upsertProcess({
        process_id: proc.process_id,
        name: proc.name,
        description: proc.description,
        department_id: proc.department_id,
        responsible_member_id: proc.responsible_member_id,
        assigned_successor_id: successorId || null,
        required_requirement_ids: proc.required_requirement_ids,
      });
      setNotice(`Updated backup for "${proc.name}".`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update backup."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteEntity(
    entity: "departments" | "members" | "requirements" | "processes",
    id: string,
    label: string
  ) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.deleteAdminEntity(entity, id);
      setNotice(`Deleted "${label}".`);
      await Promise.all([loadAll(), onWorkspaceMutated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="card loading-panel">
        <div className="loading-bar" aria-hidden="true" />
        <p>Loading...</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row-between">
        <h1>Workspace Setup</h1>
        <span className="badge" data-status={isCoordinator ? "Acknowledged" : "Draft"}>
          {isCoordinator ? "Coordinator" : "Read-Only"}
        </span>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      {/* Units / Teams / Client Accounts */}
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0, paddingBottom: 12 }}>
          <h2>Departments / Units ({departments.length})</h2>
        </div>
        <div className="dept-grid">
          {departments.map((d) => (
            <div key={d.department_id} className="dept-row row-between">
              <div>
                <strong>{d.name}</strong>
                {d.description && (
                  <div>
                    <small>{d.description}</small>
                  </div>
                )}
              </div>
              {isCoordinator && (
                <button
                  type="button"
                  className="quiet btn-sm"
                  disabled={saving}
                  onClick={() =>
                    void handleDeleteEntity("departments", d.department_id, d.name)
                  }
                >
                  Delete
                </button>
              )}
            </div>
          ))}
        </div>

        {isCoordinator && (
          <form
            onSubmit={handleAddDepartment}
            className="row-between"
            style={{ paddingTop: 12, borderTop: "1px solid var(--border)" }}
          >
            <input
              required
              placeholder="Unit / Account / Team name"
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              style={{ flex: "1 1 200px" }}
            />
            <input
              placeholder="Scope"
              value={deptDesc}
              onChange={(e) => setDeptDesc(e.target.value)}
              style={{ flex: "2 1 260px" }}
            />
            <button type="submit" className="btn-sm" disabled={saving}>
              Add Unit
            </button>
          </form>
        )}
      </div>

      {/* Members */}
      <div className="card list-panel">
        <div className="list-panel-head">
          <h2>Members ({members.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Email</th>
                <th>Designation</th>
                {isCoordinator && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.member_id}>
                  <td><strong>{m.name}</strong></td>
                  <td>{m.role_title}</td>
                  <td><small>{m.email}</small></td>
                  <td><span className="badge">{m.designation}</span></td>
                  {isCoordinator && (
                    <td>
                      {m.member_id !== currentUser.member_id && (
                        <button
                          type="button"
                          className="quiet btn-sm"
                          disabled={saving}
                          onClick={() =>
                            void handleDeleteEntity("members", m.member_id, m.name)
                          }
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isCoordinator && (
          <form
            onSubmit={handleAddMember}
            style={{
              padding: "14px 20px",
              borderTop: "1px solid var(--border)",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: 10,
            }}
          >
            <input
              required
              placeholder="Full name"
              value={memName}
              onChange={(e) => setMemName(e.target.value)}
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={memEmail}
              onChange={(e) => setMemEmail(e.target.value)}
            />
            <input
              required
              placeholder="Role title"
              value={memRole}
              onChange={(e) => setMemRole(e.target.value)}
            />
            <select
              value={memDept}
              onChange={(e) => setMemDept(e.target.value)}
            >
              {departments.map((d) => (
                <option key={d.department_id} value={d.department_id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={memDesignation}
              onChange={(e) =>
                setMemDesignation(
                  e.target.value as "outgoing" | "incoming" | "coordinator"
                )
              }
            >
              <option value="incoming">incoming</option>
              <option value="outgoing">outgoing</option>
              <option value="coordinator">coordinator</option>
            </select>
            <button type="submit" className="btn-sm" disabled={saving}>
              Add Member
            </button>
          </form>
        )}
      </div>

      {/* Requirements + Freshness SLAs */}
      <div className="card list-panel">
        <div className="list-panel-head">
          <h2>Requirements &amp; Verification SLAs ({requirements.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Requirement</th>
                <th>Unit</th>
                <th>Weight</th>
                <th>Review SLA</th>
                <th>Control</th>
                <th>Status</th>
                {isCoordinator && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {requirements.map((r) => (
                <tr key={r.requirement_id}>
                  <td>
                    <strong>{r.title}</strong>
                  </td>
                  <td>{r.department_name}</td>
                  <td>{r.weight} pts</td>
                  <td>
                    {r.review_interval_days ? `${r.review_interval_days}d` : "None"}
                  </td>
                  <td>
                    <small>{r.requires_coordinator_approval ? "Dual" : "Standard"}</small>
                  </td>
                  <td>
                    <span className="badge" data-status={r.status}>
                      {r.status}
                    </span>
                  </td>
                  {isCoordinator && (
                    <td>
                      <button
                        type="button"
                        className="quiet btn-sm"
                        disabled={saving}
                        onClick={() =>
                          void handleDeleteEntity("requirements", r.requirement_id, r.title)
                        }
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isCoordinator && (
          <form
            onSubmit={handleAddRequirement}
            style={{
              padding: "14px 20px",
              borderTop: "1px solid var(--border)",
              display: "grid",
              gridTemplateColumns: "2fr 1.2fr 80px 90px auto auto auto",
              gap: 10,
              alignItems: "center",
            }}
          >
            <input
              required
              placeholder="Requirement / SOP / Runbook title"
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
            />
            <select
              value={reqDept}
              onChange={(e) => setReqDept(e.target.value)}
            >
              {departments.map((d) => (
                <option key={d.department_id} value={d.department_id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              required
              type="number"
              min="1"
              max="100"
              value={reqWeight}
              onChange={(e) => setReqWeight(e.target.value)}
              title="Weight"
            />
            <input
              type="number"
              min="1"
              placeholder="SLA d"
              value={reqSlaDays}
              onChange={(e) => setReqSlaDays(e.target.value)}
              title="Review interval days"
            />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, width: "auto" }}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                checked={reqCritical}
                onChange={(e) => setReqCritical(e.target.checked)}
              />
              <small>Critical</small>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, width: "auto" }}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                checked={reqDualSignOff}
                onChange={(e) => setReqDualSignOff(e.target.checked)}
              />
              <small>Dual Sign-Off</small>
            </label>
            <button type="submit" className="btn-sm" disabled={saving}>
              Add Requirement
            </button>
          </form>
        )}
      </div>

      {/* Operational Processes & Backup Owners */}
      <div className="card list-panel">
        <div className="list-panel-head">
          <h2>Operational Processes &amp; Backups ({processes.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Process</th>
                <th>Owner</th>
                <th>Assigned Backup</th>
                <th>Mandatory Checks</th>
                {isCoordinator && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {processes.map((proc) => {
                const ownerName =
                  members.find((m) => m.member_id === proc.responsible_member_id)
                    ?.name ?? proc.responsible_member_id;
                return (
                  <tr key={proc.process_id}>
                    <td><strong>{proc.name}</strong></td>
                    <td>{ownerName}</td>
                    <td>
                      {isCoordinator ? (
                        <select
                          aria-label={`Backup for ${proc.name}`}
                          value={proc.assigned_successor_id ?? ""}
                          disabled={saving}
                          onChange={(e) =>
                            void handleAssignProcessSuccessor(proc, e.target.value)
                          }
                          style={{ minWidth: 165 }}
                        >
                          <option value="">Unassigned</option>
                          {members
                            .filter((m) => m.member_id !== proc.responsible_member_id)
                            .map((m) => (
                              <option key={m.member_id} value={m.member_id}>
                                {m.name}
                              </option>
                            ))}
                        </select>
                      ) : (
                        members.find((m) => m.member_id === proc.assigned_successor_id)
                          ?.name ?? "Unassigned"
                      )}
                    </td>
                    <td>{proc.required_requirement_ids.length}</td>
                    {isCoordinator && (
                      <td>
                        <button
                          type="button"
                          className="quiet btn-sm"
                          disabled={saving}
                          onClick={() =>
                            void handleDeleteEntity("processes", proc.process_id, proc.name)
                          }
                        >
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {isCoordinator && (
          <form
            onSubmit={handleAddProcess}
            className="stack"
            style={{
              padding: "16px 20px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: 10,
              }}
            >
              <input
                required
                placeholder="Process / Service name"
                value={procName}
                onChange={(e) => setProcName(e.target.value)}
              />
              <select
                value={procDept}
                onChange={(e) => setProcDept(e.target.value)}
              >
                {departments.map((d) => (
                  <option key={d.department_id} value={d.department_id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                value={procOwner}
                onChange={(e) => setProcOwner(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.member_id} value={m.member_id}>
                    Owner: {m.name}
                  </option>
                ))}
              </select>
              <select
                value={procSuccessor}
                onChange={(e) => setProcSuccessor(e.target.value)}
              >
                <option value="">Backup: Unassigned</option>
                {members.map((m) => (
                  <option key={m.member_id} value={m.member_id}>
                    Backup: {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="row-between">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {requirements.map((r) => {
                  const active = procReqIds.includes(r.requirement_id);
                  return (
                    <label
                      key={r.requirement_id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        width: "auto",
                        padding: "4px 8px",
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                        background: active ? "var(--accent-soft)" : "var(--surface)",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        style={{ width: "auto" }}
                        checked={active}
                        onChange={() =>
                          setProcReqIds((prev) =>
                            prev.includes(r.requirement_id)
                              ? prev.filter((x) => x !== r.requirement_id)
                              : [...prev, r.requirement_id]
                          )
                        }
                      />
                      <small>{r.title}</small>
                    </label>
                  );
                })}
              </div>
              <button type="submit" className="btn-sm" disabled={saving}>
                Add Process
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
