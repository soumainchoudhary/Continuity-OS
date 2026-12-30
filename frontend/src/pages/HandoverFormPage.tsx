import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { appConfig } from "../auth/config";
import { ExitInterviewPanel } from "../features/exit-interview/ExitInterviewPanel";
import { detectSensitiveContent } from "../security/guards";
import type {
  Department,
  Handover,
  KnowledgeRequirementView,
  SuccessionMember,
} from "../types/api";

export function HandoverFormPage({
  currentUserId,
  members,
}: {
  currentUserId: string;
  members: SuccessionMember[];
}) {
  const { handoverId } = useParams<{ handoverId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialDept = searchParams.get("departmentId") ?? "";
  const initialReqId = searchParams.get("requirementId");
  const renewFromId = searchParams.get("renewFrom");

  const [savedHandover, setSavedHandover] = useState<Handover | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [requirements, setRequirements] = useState<KnowledgeRequirementView[]>(
    []
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [selectedReqIds, setSelectedReqIds] = useState<string[]>(
    initialReqId ? [initialReqId] : []
  );
  const [context, setContext] = useState("");
  const [completedRaw, setCompletedRaw] = useState("");
  const [pendingRaw, setPendingRaw] = useState("");
  const [blockersRaw, setBlockersRaw] = useState("");

  const [loading, setLoading] = useState(Boolean(handoverId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [reqs, ctx] = await Promise.all([
          apiClient.getRequirements(),
          apiClient.getSimulatorContext(),
        ]);
        if (active) {
          setRequirements(reqs);
          setDepartments(ctx.departments);
          const matchedDept = ctx.departments.find(
            (d) => d.department_id === initialDept
          );
          if (!handoverId) {
            setCategory(
              matchedDept?.name ?? ctx.departments[0]?.name ?? "General"
            );
          }
        }
        if (handoverId) {
          const detail = await apiClient.getHandoverDetail(handoverId);
          if (active) {
            const h = detail.handover;
            setSavedHandover(h);
            setTitle(h.title);
            setDescription(h.description);
            setCategory(h.category ?? ctx.departments[0]?.name ?? "General");
            setRecipientId(h.recipient_user_ids[0] ?? "");
            setSelectedReqIds(h.requirement_ids ?? []);
            setContext(h.context);
            setCompletedRaw(h.completed_work.join("\n"));
            setPendingRaw(h.pending_tasks.map((t) => t.title).join("\n"));
            setBlockersRaw(h.blockers.join("\n"));
          }
        } else if (renewFromId) {
          try {
            const [outgoing, incoming] = await Promise.all([
              apiClient.listHandovers("outgoing"),
              apiClient.listHandovers("incoming"),
            ]);
            const canReadSource = [...outgoing, ...incoming].some(
              (h) => h.handover_id === renewFromId
            );
            if (canReadSource) {
              const detail = await apiClient.getHandoverDetail(renewFromId);
              if (active) {
                const h = detail.handover;
                setTitle(
                  h.title.startsWith("[Renewal]")
                    ? h.title
                    : `[Renewal] ${h.title}`
                );
                setDescription(h.description);
                setCategory(h.category ?? ctx.departments[0]?.name ?? "General");
                const candidateRecipient =
                  h.recipient_user_ids.find((id) => id !== currentUserId) ??
                  (h.sender_user_id !== currentUserId ? h.sender_user_id : "");
                setRecipientId(candidateRecipient);
                setSelectedReqIds(
                  Array.from(
                    new Set([
                      ...(initialReqId ? [initialReqId] : []),
                      ...(h.requirement_ids ?? []),
                    ])
                  )
                );
                setContext(h.context);
                setCompletedRaw(h.completed_work.join("\n"));
                setBlockersRaw(h.blockers.join("\n"));
              }
            }
          } catch {
            // Prior handover may not be readable by current user; proceed with preselected requirement.
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load handover."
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
  }, [handoverId]);

  function buildPayload() {
    return {
      title: title.trim(),
      description: description.trim(),
      category: category.trim(),
      recipient_user_ids: recipientId ? [recipientId] : [],
      requirement_ids: selectedReqIds,
      context: context.trim(),
      completed_work: completedRaw
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      pending_tasks: pendingRaw
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((t, i) => ({
          id: `task-${Date.now()}-${i}`,
          title: t,
          description: "",
          status: "Pending" as const,
          due_date: null,
        })),
      blockers: blockersRaw
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      expectedUpdatedAt: savedHandover?.updated_at,
    };
  }

  async function saveDraft(): Promise<Handover> {
    const payload = buildPayload();
    const res = savedHandover
      ? await apiClient.updateHandover(savedHandover.handover_id, payload)
      : await apiClient.createHandover(payload);
    setSavedHandover(res);
    return res;
  }

  const sensitiveMatches = detectSensitiveContent([
    title,
    description,
    context,
    completedRaw,
    pendingRaw,
    blockersRaw,
  ]);

  async function handleSubmit(e: FormEvent, shareAfterSave: boolean) {
    e.preventDefault();
    if (sensitiveMatches.length > 0) {
      setError(
        `Blocked potential secret leak (${sensitiveMatches.join(", ")}). Remove credentials or keys before saving.`
      );
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveDraft();
      if (shareAfterSave) {
        const shared = await apiClient.shareHandover(
          saved.handover_id,
          recipientId ? [recipientId] : []
        );
        navigate(`/handovers/${encodeURIComponent(shared.handover_id)}`);
        return;
      }
      setNotice(`Saved draft "${saved.title || saved.handover_id}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save handover.");
    } finally {
      setSaving(false);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const contentType = file.type || "text/plain";
      if (
        contentType.startsWith("text/") ||
        contentType === "application/json"
      ) {
        const textSample = await file.text();
        const fileSecrets = detectSensitiveContent([textSample]);
        if (fileSecrets.length > 0) {
          throw new Error(
            `Blocked potential secret in "${file.name}" (${fileSecrets.join(", ")}). Remove credentials before uploading.`
          );
        }
      }

      const draft = savedHandover ?? (await saveDraft());
      let base64: string | undefined;
      if (appConfig.mode === "local") {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < bytes.length; i += 1) {
          bin += String.fromCharCode(bytes[i]);
        }
        base64 = btoa(bin);
      }

      const { attachment, upload_url } = await apiClient.createAttachmentUpload(
        draft.handover_id,
        {
          file_name: file.name,
          content_type: contentType,
          size_bytes: file.size,
          content_base64: base64,
        }
      );

      if (upload_url.startsWith("https://")) {
        const putRes = await fetch(upload_url, {
          method: "PUT",
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: { "Content-Type": file.type || "text/plain" },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error("S3 upload failed before commit.");
        }
      }

      await apiClient.commitAttachmentUpload(
        draft.handover_id,
        attachment.attachment_id
      );
      setNotice(`Uploaded and verified "${attachment.file_name}".`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Attachment upload failed."
      );
    } finally {
      setSaving(false);
    }
  }

  function toggleRequirement(reqId: string) {
    setSelectedReqIds((prev) =>
      prev.includes(reqId) ? prev.filter((x) => x !== reqId) : [...prev, reqId]
    );
  }

  if (loading) {
    return (
      <div className="card loading-panel">
        <div className="loading-bar" aria-hidden="true" />
        <p>Loading handover editor...</p>
      </div>
    );
  }

  const recipientOptions = members.filter(
    (m) => m.member_id !== currentUserId && m.cognito_sub !== currentUserId
  );

  return (
    <div className="stack">
      <div className="row-between">
        <h1>
          {savedHandover
            ? `Edit Draft: ${savedHandover.title || "(Untitled)"}`
            : "New Handover"}
        </h1>
        {savedHandover && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              navigate(`/handovers/${encodeURIComponent(savedHandover.handover_id)}`)
            }
          >
            View Detail
          </button>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}
      {sensitiveMatches.length > 0 && (
        <div className="alert-error">
          <strong>Sensitive credential detected:</strong>{" "}
          {sensitiveMatches.join(", ")}. Keep passwords, AWS keys, and tokens out
          of handovers.
        </div>
      )}
      {notice && <div className="alert-success">{notice}</div>}

      {savedHandover && (
        <ExitInterviewPanel
          handoverId={savedHandover.handover_id}
          category={category}
          requirements={requirements.filter(
            (r) =>
              !category ||
              r.department_name.toLowerCase() === category.toLowerCase()
          )}
          onSubmitTurn={(id, payload) =>
            apiClient.submitAiExitInterviewTurn(id, payload)
          }
          onApproveSuggestions={({ summary, items }) => {
            const appended = items
              .map((i) => `### ${i.title}\n${i.content}`)
              .join("\n\n");
            setContext((prev) =>
              [prev.trim(), `Summary: ${summary}`, appended]
                .filter(Boolean)
                .join("\n\n")
            );
            const linked = items
              .map((i) => i.requirement_id)
              .filter((x): x is string => Boolean(x));
            if (linked.length > 0) {
              setSelectedReqIds((prev) => Array.from(new Set([...prev, ...linked])));
            }
          }}
        />
      )}

      <form
        onSubmit={(e) => void handleSubmit(e, false)}
        className="card form-grid"
      >
        <h2>Handover Details</h2>

        <label>
          <small>Title</small>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Handover title"
          />
        </label>

        <label>
          <small>Summary</small>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief scope summary"
          />
        </label>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <label>
            <small>Department / Category</small>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {departments.length > 0 ? (
                departments.map((d) => (
                  <option key={d.department_id} value={d.name}>
                    {d.name}
                  </option>
                ))
              ) : (
                <option value={category || "General"}>
                  {category || "General"}
                </option>
              )}
            </select>
          </label>

          <label>
            <small>Designated Successor</small>
            <select
              value={recipientId}
              onChange={(e) => setRecipientId(e.target.value)}
            >
              <option value="">Choose later...</option>
              {recipientOptions.map((m) => (
                <option key={m.member_id} value={m.cognito_sub ?? m.member_id}>
                  {m.name} &mdash; {m.role_title}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <small style={{ display: "block", marginBottom: 6 }}>
            Linked Requirements
          </small>
          <div className="checkbox-grid">
            {requirements.map((req) => {
              const checked = selectedReqIds.includes(req.requirement_id);
              return (
                <label
                  key={req.requirement_id}
                  className="check-card"
                  data-selected={checked}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRequirement(req.requirement_id)}
                  />
                  <div>
                    <strong style={{ fontSize: "0.84rem" }}>{req.title}</strong>
                    <div>
                      <small>
                        {req.department_name} &middot; {req.weight} pts (
                        {req.status})
                      </small>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <label>
          <small>Procedures &amp; Context</small>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="Key workflows, criteria, and escalation contacts"
          />
        </label>

        <label>
          <small>Completed Work</small>
          <textarea
            value={completedRaw}
            onChange={(e) => setCompletedRaw(e.target.value)}
            placeholder="One item per line"
          />
        </label>

        <label>
          <small>Pending Tasks</small>
          <textarea
            value={pendingRaw}
            onChange={(e) => setPendingRaw(e.target.value)}
            placeholder="One item per line"
          />
        </label>

        <label>
          <small>Blockers &amp; Risks</small>
          <textarea
            value={blockersRaw}
            onChange={(e) => setBlockersRaw(e.target.value)}
            placeholder="One item per line"
          />
        </label>

        <div className="row-between">
          <label style={{ width: "auto", cursor: "pointer" }}>
            <span className="badge" style={{ padding: "8px 14px" }}>
              Attach File
            </span>
            <input
              type="file"
              accept=".pdf,.md,.txt,.csv,.json,.png,.jpg,.jpeg,.webp"
              style={{ display: "none" }}
              onChange={(e) => void handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Draft"}
            </button>
            <button
              type="button"
              className="success-btn"
              disabled={saving}
              onClick={(e) => void handleSubmit(e, true)}
            >
              Share with Successor
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
