import { useState } from "react";
import type {
  AiExitInterviewRequest,
  AiExitInterviewResponse,
  InterviewTurn,
  KnowledgeRequirementView,
} from "../../types/api";

interface ExitInterviewPanelProps {
  handoverId: string;
  category: string;
  requirements: KnowledgeRequirementView[];
  onSubmitTurn: (
    handoverId: string,
    payload: AiExitInterviewRequest
  ) => Promise<AiExitInterviewResponse>;
  onApproveSuggestions: (approved: {
    summary: string;
    items: Array<{ title: string; content: string; requirement_id: string | null }>;
  }) => void;
}

export function ExitInterviewPanel({
  handoverId,
  category,
  requirements,
  onSubmitTurn,
  onApproveSuggestions,
}: ExitInterviewPanelProps) {
  const [questionPrompt, setQuestionPrompt] = useState(
    `How did your team execute ${category} workflows, and what decision boundaries must your successor follow?`
  );
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [history, setHistory] = useState<InterviewTurn[]>([]);
  const [response, setResponse] = useState<AiExitInterviewResponse | null>(null);
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>([]);
  const [editedContents, setEditedContents] = useState<Record<number, string>>(
    {}
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approvedNotice, setApprovedNotice] = useState<string | null>(null);

  async function handleSendTurn(finishRequested = false) {
    if (!currentAnswer.trim()) {
      setError("Enter your operational response before calling AI Exit Interview.");
      return;
    }
    setLoading(true);
    setError(null);
    setApprovedNotice(null);

    try {
      const res = await onSubmitTurn(handoverId, {
        category,
        requirements: requirements.map((r) => ({
          requirement_id: r.requirement_id,
          label: r.title,
          importance: r.critical ? "Required" : "Recommended",
          criticality: r.critical ? "Critical" : "Medium",
        })),
        currentAnswer: currentAnswer.trim(),
        history,
        finishRequested,
      });

      setResponse(res);
      setSelectedIndexes(res.knowledgeItems.map((_, idx) => idx));
      const initialEdits: Record<number, string> = {};
      res.knowledgeItems.forEach((item, idx) => {
        initialEdits[idx] = item.content;
      });
      setEditedContents(initialEdits);
      setHistory((prev) => [
        ...prev,
        { question: questionPrompt, answer: currentAnswer.trim() },
      ]);
      if (res.nextQuestion) {
        setQuestionPrompt(res.nextQuestion);
      }
      setCurrentAnswer("");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Continue using the manual handover fields below.`
          : "AI Exit Interview unavailable. Continue manually below."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleApprove() {
    if (!response) return;
    const chosen = response.knowledgeItems
      .map((item, idx) => ({
        idx,
        title: item.title,
        requirement_id: item.requirement_id,
        content: editedContents[idx] ?? item.content,
      }))
      .filter((entry) => selectedIndexes.includes(entry.idx));

    onApproveSuggestions({
      summary: response.summary,
      items: chosen.map(({ title, content, requirement_id }) => ({
        title,
        content,
        requirement_id,
      })),
    });
    setApprovedNotice(
      `Applied ${chosen.length} reviewed item(s) to the handover draft below. Remember to save the draft.`
    );
  }

  return (
    <div className="card stack">
      <div className="row-between">
        <div>
          <span className="eyebrow">Amazon Bedrock Assisted Capture</span>
          <h2>AI Exit Interview</h2>
        </div>
        {response && (
          <span className="badge">
            {response.source === "bedrock"
              ? `Bedrock (${response.modelId ?? "configured"})`
              : "Local Mock AI"}
          </span>
        )}
      </div>

      <div className="alert-warn">
        <strong>Human-in-the-Loop &amp; Security:</strong> Never enter real
        passwords, access keys, or personal data. AI output stays an unapproved
        suggestion until you review, edit, and click Approve below.
      </div>

      {error && <div className="alert-error">{error}</div>}
      {approvedNotice && <div className="alert-success">{approvedNotice}</div>}

      <label>
        <small>Interview Prompt</small>
        <input
          value={questionPrompt}
          onChange={(e) => setQuestionPrompt(e.target.value)}
        />
      </label>

      <label>
        <small>Your Operational Answer</small>
        <textarea
          value={currentAnswer}
          onChange={(e) => setCurrentAnswer(e.target.value)}
          placeholder="Explain how your team handled outreach, negotiation concessions, verification, or troubleshooting..."
        />
      </label>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSendTurn(false)}
        >
          {loading ? "Analysing..." : "Submit Answer & Get Follow-Up"}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={loading}
          onClick={() => void handleSendTurn(true)}
        >
          Finish Interview &amp; Summarise
        </button>
      </div>

      {response && (
        <div
          className="stack"
          style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}
        >
          {response.warnings.length > 0 && (
            <div className="alert-warn">
              {response.warnings.map((w, i) => (
                <div key={i}>&bull; {w}</div>
              ))}
            </div>
          )}

          <div>
            <strong>AI Summary (Unreviewed Suggestion):</strong>
            <p>{response.summary}</p>
          </div>

          {response.missingRequirements.length > 0 && (
            <div className="stack">
              <strong style={{ fontSize: "0.9rem" }}>
                Identified Missing Knowledge &amp; Follow-Ups
              </strong>
              {response.missingRequirements.map((mr, i) => (
                <div
                  key={i}
                  className="row-between"
                  style={{
                    padding: 10,
                    border: "1px solid #bfdbfe",
                    borderRadius: 8,
                    background: "#eff6ff",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: "0.86rem" }}>
                      {mr.suggested_follow_up ?? mr.reason}
                    </strong>
                    <div>
                      <small>
                        ({mr.requirement_id}) {mr.reason}
                      </small>
                    </div>
                  </div>
                  {mr.suggested_follow_up && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setQuestionPrompt(mr.suggested_follow_up!)}
                    >
                      Answer Next
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {response.knowledgeItems.length > 0 && (
            <div className="stack">
              <strong style={{ fontSize: "0.9rem" }}>
                Review &amp; Edit Suggestions Before Applying
              </strong>
              {response.knowledgeItems.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: 12,
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                  }}
                  className="stack"
                >
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      style={{ width: "auto" }}
                      checked={selectedIndexes.includes(idx)}
                      onChange={(e) => {
                        setSelectedIndexes((prev) =>
                          e.target.checked
                            ? [...prev, idx]
                            : prev.filter((x) => x !== idx)
                        );
                      }}
                    />
                    {item.title}
                  </label>
                  <textarea
                    value={editedContents[idx] ?? item.content}
                    onChange={(e) =>
                      setEditedContents((prev) => ({
                        ...prev,
                        [idx]: e.target.value,
                      }))
                    }
                  />
                </div>
              ))}
              <button
                type="button"
                className="success-btn"
                onClick={handleApprove}
              >
                Approve &amp; Apply to Draft
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
