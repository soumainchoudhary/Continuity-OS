import { useState } from "react";
import { detectSensitiveContent } from "../../security/guards";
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
  const storageKey = `continuityos.interview.${handoverId}`;
  const [questionPrompt, setQuestionPrompt] = useState(
    `How did your team execute ${category} workflows, and what decision boundaries must your successor follow?`
  );
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [history, setHistory] = useState<InterviewTurn[]>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { history?: InterviewTurn[] };
        if (Array.isArray(parsed.history)) return parsed.history;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [response, setResponse] = useState<AiExitInterviewResponse | null>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { response?: AiExitInterviewResponse | null };
        if (parsed.response) return parsed.response;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });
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
    const secretHits = detectSensitiveContent([questionPrompt, currentAnswer]);
    if (secretHits.length > 0) {
      setError(
        `Blocked client-side secret leak (${secretHits.join(", ")}). Remove credentials before submitting to AI.`
      );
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
      setHistory((prev) => {
        const nextHistory = [
          ...prev,
          { question: questionPrompt, answer: currentAnswer.trim() },
        ];
        try {
          sessionStorage.setItem(
            storageKey,
            JSON.stringify({ history: nextHistory, response: res })
          );
        } catch {
          // Ignore storage quota errors
        }
        return nextHistory;
      });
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
        <h2>Exit Interview</h2>
        {response && (
          <span className="badge">
            {response.source === "bedrock"
              ? `Bedrock (${response.modelId ?? "configured"})`
              : "Local"}
          </span>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}
      {approvedNotice && <div className="alert-success">{approvedNotice}</div>}

      <label>
        <small>Question</small>
        <input
          value={questionPrompt}
          onChange={(e) => setQuestionPrompt(e.target.value)}
        />
      </label>

      <label>
        <small>Response</small>
        <textarea
          value={currentAnswer}
          onChange={(e) => setCurrentAnswer(e.target.value)}
          placeholder="Describe procedures, contacts, or decision rules"
        />
      </label>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSendTurn(false)}
        >
          {loading ? "Analysing..." : "Submit Answer"}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={loading}
          onClick={() => void handleSendTurn(true)}
        >
          Generate Summary
        </button>
      </div>

      {response && (
        <div
          className="stack"
          style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 14 }}
        >
          {response.warnings.length > 0 && (
            <div className="alert-warn">
              {response.warnings.map((w, i) => (
                <div key={i}>&bull; {w}</div>
              ))}
            </div>
          )}

          <div>
            <strong>Draft Summary</strong>
            <p>{response.summary}</p>
          </div>

          {response.missingRequirements.length > 0 && (
            <div className="stack">
              <strong style={{ fontSize: "0.9rem" }}>
                Open Follow-Ups
              </strong>
              {response.missingRequirements.map((mr, i) => (
                <div key={i} className="dept-row row-between">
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
                      className="secondary btn-sm"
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
                Suggested Items
              </strong>
              {response.knowledgeItems.map((item, idx) => (
                <div
                  key={idx}
                  className="dept-row stack"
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
                Apply to Draft
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
