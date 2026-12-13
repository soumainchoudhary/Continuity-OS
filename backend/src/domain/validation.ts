import {
  HttpError,
  type CreateAttachmentInput,
  type CreateOrUpdateHandoverInput,
  type Handover,
  type HandoverStatus,
  type PendingTask,
  type ReferenceLink,
  type SimulationRequest,
  type ValidationError,
} from "../types/domain";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const DISALLOWED_EXTENSIONS = [
  ".exe",
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".js",
  ".msi",
  ".dll",
  ".scr",
  ".html",
  ".svg",
];

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((item) => typeof item === "string");
}

export function validateDraftInput(payload: unknown): CreateOrUpdateHandoverInput {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }

  const raw = payload as Record<string, unknown>;
  const errors: ValidationError[] = [];

  if (raw.title !== undefined && typeof raw.title !== "string") {
    errors.push({ field: "title", message: "title must be a string." });
  }
  if (raw.description !== undefined && typeof raw.description !== "string") {
    errors.push({ field: "description", message: "description must be a string." });
  }
  if (raw.category !== undefined && typeof raw.category !== "string") {
    errors.push({ field: "category", message: "category must be a string." });
  }
  if (raw.context !== undefined && typeof raw.context !== "string") {
    errors.push({ field: "context", message: "context must be a string." });
  }

  if (raw.recipient_user_ids !== undefined) {
    if (
      !Array.isArray(raw.recipient_user_ids) ||
      !raw.recipient_user_ids.every(
        (id) => typeof id === "string" && id.trim().length > 0
      )
    ) {
      errors.push({
        field: "recipient_user_ids",
        message: "recipient_user_ids must be an array of non-empty strings.",
      });
    } else if (raw.recipient_user_ids.length > 1) {
      errors.push({
        field: "recipient_user_ids",
        message: "At most one designated successor is supported for the MVP.",
      });
    }
  }

  if (raw.requirement_ids !== undefined) {
    if (
      !Array.isArray(raw.requirement_ids) ||
      !raw.requirement_ids.every(
        (id) => typeof id === "string" && id.trim().length > 0
      )
    ) {
      errors.push({
        field: "requirement_ids",
        message: "requirement_ids must be an array of non-empty requirement IDs.",
      });
    }
  }

  if (raw.completed_work !== undefined && !isStringArray(raw.completed_work)) {
    errors.push({
      field: "completed_work",
      message: "completed_work must be an array of strings.",
    });
  }
  if (raw.blockers !== undefined && !isStringArray(raw.blockers)) {
    errors.push({
      field: "blockers",
      message: "blockers must be an array of strings.",
    });
  }
  if (raw.decisions !== undefined && !isStringArray(raw.decisions)) {
    errors.push({
      field: "decisions",
      message: "decisions must be an array of strings.",
    });
  }
  if (raw.pending_tasks !== undefined && !Array.isArray(raw.pending_tasks)) {
    errors.push({
      field: "pending_tasks",
      message: "pending_tasks must be an array.",
    });
  }
  if (raw.references !== undefined && !Array.isArray(raw.references)) {
    errors.push({
      field: "references",
      message: "references must be an array.",
    });
  }
  if (
    raw.expectedUpdatedAt !== undefined &&
    typeof raw.expectedUpdatedAt !== "string"
  ) {
    errors.push({
      field: "expectedUpdatedAt",
      message: "expectedUpdatedAt must be an ISO timestamp string.",
    });
  }

  if (errors.length > 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid handover input.", errors);
  }

  const cleaned: CreateOrUpdateHandoverInput = {};
  if (raw.title !== undefined) cleaned.title = raw.title as string;
  if (raw.description !== undefined) cleaned.description = raw.description as string;
  if (raw.category !== undefined) cleaned.category = raw.category as string;
  if (raw.priority !== undefined) {
    cleaned.priority = raw.priority as CreateOrUpdateHandoverInput["priority"];
  }
  if (raw.recipient_user_ids !== undefined) {
    cleaned.recipient_user_ids = Array.from(
      new Set((raw.recipient_user_ids as string[]).map((s) => s.trim()))
    );
  }
  if (raw.context !== undefined) cleaned.context = raw.context as string;
  if (raw.completed_work !== undefined) {
    cleaned.completed_work = raw.completed_work as string[];
  }
  if (raw.pending_tasks !== undefined) {
    cleaned.pending_tasks = raw.pending_tasks as PendingTask[];
  }
  if (raw.blockers !== undefined) cleaned.blockers = raw.blockers as string[];
  if (raw.decisions !== undefined) cleaned.decisions = raw.decisions as string[];
  if (raw.references !== undefined) cleaned.references = raw.references as ReferenceLink[];
  if (raw.requirement_ids !== undefined) {
    cleaned.requirement_ids = Array.from(
      new Set((raw.requirement_ids as string[]).map((s) => s.trim()))
    );
  }
  if (raw.expectedUpdatedAt !== undefined) {
    cleaned.expectedUpdatedAt = raw.expectedUpdatedAt as string;
  }
  return cleaned;
}

export function validateReadyToShare(handover: Handover): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!handover.title || handover.title.trim().length === 0) {
    errors.push({ field: "title", message: "Title is required before sharing." });
  }
  if (!handover.recipient_user_ids || handover.recipient_user_ids.length === 0) {
    errors.push({
      field: "recipient_user_ids",
      message: "One designated successor is required before sharing.",
    });
  } else if (handover.recipient_user_ids.length > 1) {
    errors.push({
      field: "recipient_user_ids",
      message: "At most one designated successor is supported for the MVP.",
    });
  } else if (handover.recipient_user_ids.includes(handover.sender_user_id)) {
    errors.push({
      field: "recipient_user_ids",
      message: "Sender cannot share a handover with themselves.",
    });
  }

  if (
    (!handover.context || handover.context.trim().length === 0) &&
    handover.pending_tasks.length === 0
  ) {
    errors.push({
      field: "context",
      message: "Provide background context or at least one pending task before sharing.",
    });
  }

  return errors;
}

export function validateAttachmentRequest(input: CreateAttachmentInput): void {
  if (!input.file_name || typeof input.file_name !== "string") {
    throw new HttpError(400, "VALIDATION_ERROR", "file_name is required.");
  }
  const lowerName = input.file_name.toLowerCase();
  if (DISALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    throw new HttpError(
      400,
      "DISALLOWED_FILE_TYPE",
      "Executable or active-content file types are not permitted."
    );
  }
  if (
    !input.content_type ||
    !ALLOWED_CONTENT_TYPES.has(input.content_type.toLowerCase())
  ) {
    throw new HttpError(
      400,
      "DISALLOWED_MIME_TYPE",
      `Unsupported content_type: ${input.content_type}`
    );
  }
  if (
    !Number.isFinite(input.size_bytes) ||
    input.size_bytes <= 0 ||
    input.size_bytes > MAX_ATTACHMENT_BYTES
  ) {
    throw new HttpError(
      400,
      "INVALID_FILE_SIZE",
      `File size must be between 1 byte and ${MAX_ATTACHMENT_BYTES} bytes.`
    );
  }
}

const VALID_TRANSITIONS: Record<HandoverStatus, HandoverStatus[]> = {
  Draft: ["Shared", "Archived"],
  Shared: ["Acknowledged", "Archived"],
  Acknowledged: ["Archived"],
  Archived: [],
};

export function assertValidStatusTransition(
  current: HandoverStatus,
  next: HandoverStatus
): void {
  if (current === next) return;
  if (!VALID_TRANSITIONS[current].includes(next)) {
    throw new HttpError(
      409,
      "INVALID_STATE_TRANSITION",
      `Cannot transition handover from ${current} to ${next}.`
    );
  }
}

export function validateSimulationRequest(payload: unknown): SimulationRequest {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }
  const raw = payload as Record<string, unknown>;
  if (
    !Array.isArray(raw.departing_member_ids) ||
    !raw.departing_member_ids.every(
      (id) => typeof id === "string" && id.trim().length > 0
    )
  ) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "departing_member_ids must be an array of non-empty member ID strings."
    );
  }
  if (
    raw.department_id !== undefined &&
    raw.department_id !== null &&
    typeof raw.department_id !== "string"
  ) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "department_id must be a string when provided."
    );
  }
  return {
    departing_member_ids: raw.departing_member_ids.map((id) => id.trim()),
    department_id:
      typeof raw.department_id === "string" && raw.department_id.trim()
        ? raw.department_id.trim()
        : undefined,
  };
}
