import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { getAuthToken } from "../auth/cognito";
import { appConfig } from "../auth/config";
import { isSafeDownloadUrl } from "../security/guards";
import type {
  AiSummaryOutput,
  HandoverDetailResponse,
  SuccessionMember,
} from "../types/api";

export function HandoverDetailPage({
  currentUserId,
  members,
}: {
  currentUserId: string;
  members: SuccessionMember[];
}) {
  const { handoverId } = useParams<{ handoverId: string }>();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<HandoverDetailResponse | null>(null);
  const [aiSummary, setAiSummary] = useState<AiSummaryOutput | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const memberName = (id: string) =>
    members.find((m) => m.member_id === id || m.cognito_sub === id)?.name ?? id;

  async function refresh() {
    if (!handoverId) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(await apiClient.getHandoverDetail(handoverId));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load handover."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [handoverId]);

  if (loading) {
    return (
      <div className="card loading-panel">
        <div className="loading-bar" aria-hidden="true" />
        <p>Loading handover workspace...</p>
      </div>
    );
  }
  if (error || !detail) {
    return (
      <div className="alert-error">{error ?? "Handover not found."}</div>
    );
  }

  const { handover, attachments, activity } = detail;
  const isSender = handover.sender_user_id === currentUserId;
  const isRecipient = handover.recipient_user_ids.includes(currentUserId);
  const canEdit = isSender && handover.status === "Draft";
  const canAck = isRecipient && !isSender && handover.status === "Shared";
  const canArchive = isSender && handover.status !== "Archived";

  async function handleAcknowledge() {
    setBusy(true);
    setError(null);
    try {
      await apiClient.acknowledgeHandover(handover.handover_id);
      setNotice(
        "Receipt acknowledged! Knowledge Debt & Readiness scores have been recalculated."
      );
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Acknowledgement failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive() {
    setBusy(true);
    setError(null);
    try {
      await apiClient.archiveHandover(handover.handover_id);
      setNotice("Handover archived.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateAiSummary() {
    setBusy(true);
    setError(null);
    try {
      setAiSummary(await apiClient.requestAiSummary(handover.handover_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI Summary unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload(attId: string) {
    try {
      const { download_url, attachment } =
        await apiClient.getAttachmentDownload(handover.handover_id, attId);
      if (!isSafeDownloadUrl(download_url)) {
        throw new Error("Blocked unsafe download URL.");
      }
      if (download_url.startsWith("https://")) {
        window.open(download_url, "_blank", "noopener,noreferrer");
        return;
      }
      const token = await getAuthToken();
      const res = await fetch(`${appConfig.apiBaseUrl}${download_url}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        redirect: "error",
        referrerPolicy: "no-referrer",
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = attachment.file_name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    }
  }

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h1>{handover.title || "(Untitled)"}</h1>
            <span className="badge" data-status={handover.status}>
              {handover.status}
            </span>
          </div>
          <p>
            From <strong>{memberName(handover.sender_user_id)}</strong> &middot;
            To{" "}
            <strong>
              {handover.recipient_user_ids.map(memberName).join(", ") ||
                "Unassigned"}
            </strong>{" "}
            &middot; {handover.category ?? "General"}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canEdit && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/handovers/${encodeURIComponent(handover.handover_id)}/edit`
                )
              }
            >
              Edit Draft / AI Exit Interview
            </button>
          )}
          {canAck && (
            <button
              type="button"
              className="success-btn"
              disabled={busy}
              onClick={() => void handleAcknowledge()}
            >
              {busy ? "Acknowledging..." : "Acknowledge Receipt"}
            </button>
          )}
          {canArchive && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void handleArchive()}
            >
              Archive
            </button>
          )}
        </div>
      </div>

      {notice && <div className="alert-success">{notice}</div>}
      {error && <div className="alert-error">{error}</div>}

      <div className="detail-grid">
        <div className="stack">
          <div className="card stack">
            <div>
              <div className="eyebrow">Context &amp; Operational Procedures</div>
              <p style={{ color: "var(--ink)", whiteSpace: "pre-wrap", marginTop: 6 }}>
                {handover.context || "No context recorded."}
              </p>
            </div>

            <div>
              <div className="eyebrow">Pending Tasks</div>
              <ul style={{ marginTop: 8, paddingLeft: 0, listStyle: "none", display: "grid", gap: 8 }}>
                {handover.pending_tasks.length === 0 ? (
                  <li><small>None recorded</small></li>
                ) : (
                  handover.pending_tasks.map((t) => (
                    <li key={t.id} className="dept-row row-between">
                      <strong>{t.title}</strong>
                      <span className="badge" data-status={t.status === "Done" ? "Acknowledged" : "Draft"}>
                        {t.status}
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div>
              <div className="eyebrow">Completed Work</div>
              <ul style={{ marginTop: 6, paddingLeft: 20 }}>
                {handover.completed_work.length === 0 ? (
                  <li>None recorded</li>
                ) : (
                  handover.completed_work.map((w, i) => <li key={i}>{w}</li>)
                )}
              </ul>
            </div>

            <div>
              <div className="eyebrow">Blockers &amp; Risks</div>
              <ul style={{ marginTop: 6, paddingLeft: 20 }}>
                {handover.blockers.length === 0 ? (
                  <li>None recorded</li>
                ) : (
                  handover.blockers.map((b, i) => <li key={i}>{b}</li>)
                )}
              </ul>
            </div>
          </div>

          <div className="card stack">
            <div className="row-between">
              <div>
                <div className="eyebrow">AI Assistance</div>
                <h3>Optional AI Summary</h3>
              </div>
              <button
                type="button"
                className="secondary btn-sm"
                disabled={busy}
                onClick={() => void handleGenerateAiSummary()}
              >
                Generate AI Summary
              </button>
            </div>
            {aiSummary && (
              <div className="stack">
                <p style={{ color: "var(--ink)" }}>{aiSummary.summary}</p>
                {aiSummary.open_questions.length > 0 && (
                  <div>
                    <strong>Open Questions:</strong>
                    <ul style={{ paddingLeft: 20, marginTop: 6 }}>
                      {aiSummary.open_questions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <Link to="/">
              <button type="button" className="quiet">
                &larr; Back to Knowledge Debt Dashboard
              </button>
            </Link>
          </div>
        </div>

        <aside className="stack">
          <div className="card stack">
            <h3>Transfer Metadata</h3>
            <dl className="meta-dl">
              <dt>Sender</dt><dd>{memberName(handover.sender_user_id)}</dd>
              <dt>Successor</dt><dd>{handover.recipient_user_ids.map(memberName).join(", ") || "Unassigned"}</dd>
              <dt>Category</dt><dd>{handover.category ?? "General"}</dd>
              <dt>Updated</dt><dd>{new Date(handover.updated_at).toLocaleDateString()}</dd>
              {handover.shared_at && <><dt>Shared</dt><dd>{new Date(handover.shared_at).toLocaleDateString()}</dd></>}
              {handover.acknowledged_at && <><dt>Acknowledged</dt><dd>{new Date(handover.acknowledged_at).toLocaleDateString()}</dd></>}
            </dl>
            {handover.requirement_ids && handover.requirement_ids.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Linked Requirements</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {handover.requirement_ids.map((rid) => (
                    <span key={rid} className="badge" data-status="Shared">
                      {rid}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="card stack">
            <h3>Committed Attachments ({attachments.length})</h3>
            {attachments.length === 0 ? (
              <small>No committed attachments.</small>
            ) : (
              attachments.map((att) => (
                <div key={att.attachment_id} className="dept-row row-between">
                  <div>
                    <strong style={{ fontSize: "0.86rem" }}>{att.file_name}</strong>
                    <div>
                      <small>{att.size_bytes} bytes</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="secondary btn-sm"
                    onClick={() => void handleDownload(att.attachment_id)}
                  >
                    Download
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="card stack">
            <h3>Activity Timeline ({activity.length})</h3>
            {activity.length === 0 ? (
              <small>No activity recorded.</small>
            ) : (
              <ol className="timeline">
                {activity.map((ev) => (
                  <li key={ev.event_id}>
                    <strong style={{ textTransform: "capitalize" }}>{ev.event_type}</strong>{" "}
                    by {memberName(ev.actor_user_id)}
                    <div>
                      <small>{new Date(ev.event_timestamp).toLocaleString()}</small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
