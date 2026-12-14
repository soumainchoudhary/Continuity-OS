import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { appConfig } from "../auth/config";
import { ExitInterviewPanel } from "../features/exit-interview/ExitInterviewPanel";
import { detectSensitiveContent } from "../security/guards";
import type {
  Handover,
  KnowledgeRequirementView,
  SuccessionMember,
} from "../types/api";

const CATEGORY_BY_DEPT: Record<string, string> = {
  sponsorship: "Sponsorship",
  "technical-operations": "Technical Operations",
  "event-management": "Event Management",
};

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

  const [savedHandover, setSavedHandover] = useState<Handover | null>(null);
  const [requirements, setRequirements] = useState<KnowledgeRequirementView[]>(
    []
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(
    CATEGORY_BY_DEPT[initialDept] ?? "Sponsorship"
  );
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
        const reqs = await apiClient.getRequirements();
        if (active) setRequirements(reqs);
        if (handoverId) {
          const detail = await apiClient.getHandoverDetail(handoverId);
          if (active) {
            const h = detail.handover;
            setSavedHandover(h);
            setTitle(h.title);
            setDescription(h.description);
            setCategory(h.category ?? "Sponsorship");
            setRecipientId(h.recipient_user_ids[0] ?? "");
            setSelectedReqIds(h.requirement_ids ?? []);
            setContext(h.context);
            setCompletedRaw(h.completed_work.join("\n"));
            setPendingRaw(h.pending_tasks.map((t) => t.title).join("\n"));
            setBlockersRaw(h.blockers.join("\n"));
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
      const draft = savedHandover ?? (await saveDraft());
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 1) {
        bin += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(bin);
      const { attachment, upload_url } = await apiClient.createAttachmentUpload(
        draft.handover_id,
        {
          file_name: file.name,
          content_type: file.type || "text/plain",
          size_bytes: file.size,
          content_base64:
            appConfig.mode === "local" ? base64 : undefined,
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
        <div>
          <span className="eyebrow">Handover Authoring</span>
          <h1>
            {savedHandover
              ? `Edit Draft: ${savedHandover.title || "(Untitled)"}`
              : "Create Handover & Run AI Exit Interview"}
          </h1>
        </div>
        {savedHandover && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              navigate(`/handovers/${encodeURIComponent(savedHandover.handover_id)}`)
            }
          >
            View Detail Page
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

      {!savedHandover && (
        <div className="alert-warn">
          Save your initial draft title/details below to unlock the AI Exit
          Interview and verified file attachments for this handover.
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e, false)}
        className="card form-grid"
      >
        <h2>Structured Handover Content</h2>

        <label>
          <small>Title *</small>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Sponsorship negotiation strategy"
          />
        </label>

        <label>
          <small>Short Description</small>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Concise summary of next steps for the successor"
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
              <option value="Sponsorship">Sponsorship</option>
              <option value="Technical Operations">Technical Operations</option>
              <option value="Event Management">Event Management</option>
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
            Link Knowledge Requirements Satisfied by This Handover (
            <code>requirement_ids</code>)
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
          <small>Operational Context &amp; Procedures *</small>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="Document exact criteria, concession rules, escalation contacts, or approved AI Exit Interview extracts..."
          />
        </label>

        <label>
          <small>Completed Work (one per line)</small>
          <textarea
            value={completedRaw}
            onChange={(e) => setCompletedRaw(e.target.value)}
          />
        </label>

        <label>
          <small>Pending Tasks (one per line)</small>
          <textarea
            value={pendingRaw}
            onChange={(e) => setPendingRaw(e.target.value)}
          />
        </label>

        <label>
          <small>Blockers &amp; Risks (one per line)</small>
          <textarea
            value={blockersRaw}
            onChange={(e) => setBlockersRaw(e.target.value)}
          />
        </label>

        <div className="row-between">
          <label style={{ width: "auto", cursor: "pointer" }}>
            <span className="badge" style={{ padding: "8px 14px" }}>
              Attach Supporting Document (.md, .txt, .pdf, .png)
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
