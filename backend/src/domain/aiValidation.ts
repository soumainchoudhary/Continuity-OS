import {
  HttpError,
  type AiExitInterviewRequest,
  type AiExitInterviewResponse,
  type AiSummaryOutput,
} from "../types/domain";

export const MAX_INTERVIEW_TURNS = 10;
export const MAX_ANSWER_LENGTH = 4000;
export const MAX_HISTORY_ITEM_LENGTH = 2000;

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "AWS Temporary Key", regex: /\bASIA[0-9A-Z]{16}\b/g },
  {
    label: "Private Key Block",
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  },
  {
    label: "JWT Bearer Token",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    label: "GitHub Token",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    label: "Stripe Secret Key",
    regex: /\b[sr]k_(?:live|test)_[0-9a-zA-Z]{16,}\b/g,
  },
  {
    label: "Slack Token",
    regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    label: "Database Credential URI",
    regex: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@[^\s]+/gi,
  },
  {
    label: "Credential Assignment",
    regex: /\b(password|passwd|client_secret|api[_-]?key|secret[_-]?key|access[_-]?token)\s*[:=]\s*\S+/gi,
  },
];

export function redactSecrets(rawText: string): {
  sanitized: string;
  warnings: string[];
} {
  let sanitized = rawText;
  const warnings: string[] = [];

  for (const p of SECRET_PATTERNS) {
    p.regex.lastIndex = 0;
    if (p.regex.test(sanitized)) {
      p.regex.lastIndex = 0;
      sanitized = sanitized.replace(p.regex, "[REDACTED_SECRET]");
      warnings.push(
        `Potential ${p.label} detected and redacted before model processing.`
      );
    }
  }

  return { sanitized, warnings };
}

export function detectBlockedSecrets(fields: Array<string | undefined>): string[] {
  const combined = fields.filter(Boolean).join("\n");
  if (!combined.trim()) return [];
  const findings: string[] = [];
  for (const p of SECRET_PATTERNS) {
    p.regex.lastIndex = 0;
    if (p.regex.test(combined)) {
      findings.push(p.label);
    }
  }
  return findings;
}

export function validateInterviewRequest(payload: unknown): AiExitInterviewRequest {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }

  const raw = payload as Record<string, unknown>;
  if (typeof raw.category !== "string" || raw.category.trim().length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "category is required.");
  }
  if (typeof raw.currentAnswer !== "string" || raw.currentAnswer.trim().length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "currentAnswer is required.");
  }
  if (raw.currentAnswer.length > MAX_ANSWER_LENGTH) {
    throw new HttpError(
      400,
      "INPUT_TOO_LARGE",
      `currentAnswer exceeds maximum length of ${MAX_ANSWER_LENGTH} characters.`
    );
  }

  const requirements = Array.isArray(raw.requirements)
    ? raw.requirements.filter(
        (r): r is AiExitInterviewRequest["requirements"][number] =>
          typeof r === "object" &&
          r !== null &&
          typeof (r as { requirement_id?: unknown }).requirement_id === "string" &&
          typeof (r as { label?: unknown }).label === "string"
      )
    : [];

  const history = Array.isArray(raw.history)
    ? raw.history
        .slice(-MAX_INTERVIEW_TURNS)
        .filter(
          (h): h is AiExitInterviewRequest["history"][number] =>
            typeof h === "object" &&
            h !== null &&
            typeof (h as { question?: unknown }).question === "string" &&
            typeof (h as { answer?: unknown }).answer === "string"
        )
        .map((h) => ({
          question: h.question.slice(0, MAX_HISTORY_ITEM_LENGTH),
          answer: h.answer.slice(0, MAX_HISTORY_ITEM_LENGTH),
        }))
    : [];

  return {
    category: raw.category.trim(),
    requirements,
    currentAnswer: raw.currentAnswer.trim(),
    history,
    finishRequested: Boolean(raw.finishRequested),
  };
}

export function parseAndValidateAiSummaryOutput(rawOutput: unknown): AiSummaryOutput {
  if (typeof rawOutput !== "object" || rawOutput === null || Array.isArray(rawOutput)) {
    throw new HttpError(502, "AI_INVALID_OUTPUT", "AI summary output was not an object.");
  }
  const obj = rawOutput as Record<string, unknown>;
  if (typeof obj.summary !== "string" || !obj.summary.trim()) {
    throw new HttpError(502, "AI_INVALID_OUTPUT", "AI summary missing summary field.");
  }
  const asStrings = (v: unknown) =>
    Array.isArray(v) ? v.filter((i): i is string => typeof i === "string") : [];

  const pending_tasks = Array.isArray(obj.pending_tasks)
    ? obj.pending_tasks
        .filter((t): t is Record<string, unknown> => typeof t === "object" && t !== null)
        .map((t) => ({
          title: typeof t.title === "string" ? t.title : "Untitled task",
          description: typeof t.description === "string" ? t.description : "",
          due_date: typeof t.due_date === "string" ? t.due_date : null,
          confidence: typeof t.confidence === "number" ? t.confidence : undefined,
        }))
    : [];

  return {
    summary: obj.summary,
    completed_work: asStrings(obj.completed_work),
    pending_tasks,
    blockers: asStrings(obj.blockers),
    decisions: asStrings(obj.decisions),
    open_questions: asStrings(obj.open_questions),
    missing_information: asStrings(obj.missing_information),
  };
}

export function parseAndValidateInterviewOutput(
  rawOutput: unknown,
  allowedRequirementIds: Set<string>
): AiExitInterviewResponse {
  if (typeof rawOutput !== "object" || rawOutput === null || Array.isArray(rawOutput)) {
    throw new HttpError(
      502,
      "AI_INVALID_OUTPUT",
      "AI interview output was not a JSON object."
    );
  }
  const obj = rawOutput as Record<string, unknown>;
  if (obj.status !== "continue" && obj.status !== "ready_for_review") {
    throw new HttpError(502, "AI_INVALID_OUTPUT", "AI interview output invalid status.");
  }
  if (typeof obj.summary !== "string" || !obj.summary.trim()) {
    throw new HttpError(502, "AI_INVALID_OUTPUT", "AI interview output missing summary.");
  }

  const nextQuestion = typeof obj.nextQuestion === "string" ? obj.nextQuestion : null;
  const knowledgeItems = Array.isArray(obj.knowledgeItems)
    ? obj.knowledgeItems
        .filter((i): i is Record<string, unknown> => typeof i === "object" && i !== null)
        .map((item) => ({
          title: typeof item.title === "string" ? item.title.slice(0, 180) : "Untitled item",
          requirement_id:
            typeof item.requirement_id === "string" &&
            allowedRequirementIds.has(item.requirement_id)
              ? item.requirement_id
              : null,
          content: typeof item.content === "string" ? item.content.slice(0, 2000) : "",
          source_turn_index:
            typeof item.source_turn_index === "number" ? item.source_turn_index : 0,
        }))
    : [];

  const missingRequirements = Array.isArray(obj.missingRequirements)
    ? obj.missingRequirements
        .filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null)
        .filter(
          (m) =>
            typeof m.requirement_id === "string" &&
            allowedRequirementIds.has(m.requirement_id)
        )
        .map((m) => ({
          requirement_id: m.requirement_id as string,
          reason:
            typeof m.reason === "string"
              ? m.reason.slice(0, 500)
              : "Missing operational detail.",
          suggested_follow_up:
            typeof m.suggested_follow_up === "string"
              ? m.suggested_follow_up.slice(0, 500)
              : null,
        }))
    : [];

  const warnings = Array.isArray(obj.warnings)
    ? obj.warnings.filter((w): w is string => typeof w === "string").slice(0, 10)
    : [];

  return {
    status: obj.status,
    nextQuestion,
    summary: obj.summary.slice(0, 1500),
    knowledgeItems,
    missingRequirements,
    warnings,
  };
}
