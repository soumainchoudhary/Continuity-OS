import { randomUUID } from "node:crypto";
import { detectBlockedSecrets } from "./aiValidation";
import {
  HttpError,
  type CreateAttachmentInput,
  type CreateOrUpdateHandoverInput,
  type Handover,
  type HandoverStatus,
  type PendingTask,
  type ReferenceLink,
  type SimulationRequest,
  type SuccessionMember,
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

const VALID_PRIORITIES = new Set(["Low", "Medium", "High", "Critical"]);
const VALID_TASK_STATUSES = new Set(["Pending", "In Progress", "Blocked", "Done"]);

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((item) => typeof item === "string");
}

function isSafeReferenceUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function validateDraftInput(payload: unknown): CreateOrUpdateHandoverInput {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }

  const raw = payload as Record<string, unknown>;
  const errors: ValidationError[] = [];

  if (raw.title !== undefined) {
    if (typeof raw.title !== "string") {
      errors.push({ field: "title", message: "title must be a string." });
    } else if (raw.title.length > 200) {
      errors.push({ field: "title", message: "title must be at most 200 characters." });
    }
  }
  if (raw.description !== undefined) {
    if (typeof raw.description !== "string") {
      errors.push({ field: "description", message: "description must be a string." });
    } else if (raw.description.length > 1000) {
      errors.push({ field: "description", message: "description must be at most 1000 characters." });
    }
  }
  if (raw.category !== undefined) {
    if (typeof raw.category !== "string") {
      errors.push({ field: "category", message: "category must be a string." });
    } else if (raw.category.length > 120) {
      errors.push({ field: "category", message: "category must be at most 120 characters." });
    }
  }
  if (raw.context !== undefined) {
    if (typeof raw.context !== "string") {
      errors.push({ field: "context", message: "context must be a string." });
    } else if (raw.context.length > 32000) {
      errors.push({ field: "context", message: "context must be at most 32000 characters." });
    }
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
    } else if (raw.requirement_ids.length > 50) {
      errors.push({
        field: "requirement_ids",
        message: "At most 50 requirement_ids are permitted per handover.",
      });
    }
  }

  if (raw.completed_work !== undefined) {
    if (!isStringArray(raw.completed_work)) {
      errors.push({
        field: "completed_work",
        message: "completed_work must be an array of strings.",
      });
    } else if (
      raw.completed_work.length > 50 ||
      raw.completed_work.some((s) => s.length > 1000)
    ) {
      errors.push({
        field: "completed_work",
        message: "completed_work allows at most 50 items of up to 1000 characters each.",
      });
    }
  }
  if (raw.blockers !== undefined) {
    if (!isStringArray(raw.blockers)) {
      errors.push({
        field: "blockers",
        message: "blockers must be an array of strings.",
      });
    } else if (
      raw.blockers.length > 50 ||
      raw.blockers.some((s) => s.length > 1000)
    ) {
      errors.push({
        field: "blockers",
        message: "blockers allows at most 50 items of up to 1000 characters each.",
      });
    }
  }
  if (raw.decisions !== undefined) {
    if (!isStringArray(raw.decisions)) {
      errors.push({
        field: "decisions",
        message: "decisions must be an array of strings.",
      });
    } else if (
      raw.decisions.length > 50 ||
      raw.decisions.some((s) => s.length > 1000)
    ) {
      errors.push({
        field: "decisions",
        message: "decisions allows at most 50 items of up to 1000 characters each.",
      });
    }
  }
  if (
    raw.priority !== undefined &&
    (typeof raw.priority !== "string" || !VALID_PRIORITIES.has(raw.priority))
  ) {
    errors.push({
      field: "priority",
      message: "priority must be Low, Medium, High, or Critical.",
    });
  }
  if (raw.pending_tasks !== undefined) {
    if (!Array.isArray(raw.pending_tasks)) {
      errors.push({
        field: "pending_tasks",
        message: "pending_tasks must be an array.",
      });
    } else if (raw.pending_tasks.length > 50) {
      errors.push({
        field: "pending_tasks",
        message: "pending_tasks allows at most 50 items.",
      });
    } else {
      for (const t of raw.pending_tasks) {
        if (
          typeof t !== "object" ||
          t === null ||
          typeof (t as { title?: unknown }).title !== "string" ||
          !(t as { title: string }).title.trim() ||
          (t as { title: string }).title.length > 200 ||
          ((t as { description?: unknown }).description !== undefined &&
            (typeof (t as { description?: unknown }).description !== "string" ||
              (t as { description: string }).description.length > 1000)) ||
          ((t as { status?: unknown }).status !== undefined &&
            (typeof (t as { status?: unknown }).status !== "string" ||
              !VALID_TASK_STATUSES.has((t as { status: string }).status)))
        ) {
          errors.push({
            field: "pending_tasks",
            message: "Each pending task must have a non-empty title (<=200 chars), description (<=1000 chars), and valid status.",
          });
          break;
        }
      }
    }
  }
  if (raw.references !== undefined) {
    if (!Array.isArray(raw.references)) {
      errors.push({
        field: "references",
        message: "references must be an array.",
      });
    } else if (raw.references.length > 30) {
      errors.push({
        field: "references",
        message: "references allows at most 30 links.",
      });
    } else {
      for (const r of raw.references) {
        if (
          typeof r !== "object" ||
          r === null ||
          typeof (r as { label?: unknown }).label !== "string" ||
          (r as { label: string }).label.length > 120 ||
          typeof (r as { url?: unknown }).url !== "string" ||
          (r as { url: string }).url.length > 2000 ||
          !isSafeReferenceUrl((r as { url: string }).url)
        ) {
          errors.push({
            field: "references",
            message: "Each reference link must have a label (<=120 chars) and valid http:// or https:// URL (<=2000 chars).",
          });
          break;
        }
      }
    }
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

  const secretHits = detectBlockedSecrets([
    cleaned.title,
    cleaned.description,
    cleaned.context,
    ...(cleaned.completed_work ?? []),
    ...(cleaned.blockers ?? []),
    ...(cleaned.decisions ?? []),
    ...(cleaned.pending_tasks ?? []).flatMap((t) => [t.title, t.description]),
  ]);
  if (secretHits.length > 0) {
    throw new HttpError(
      400,
      "SECRET_DETECTED",
      `Blocked sensitive credential content (${secretHits.join(", ")}). Remove secrets before saving handovers.`
    );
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
  Shared: ["Draft", "Acknowledged", "Archived"],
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

function slugId(prefix: string, label: string): string {
  const clean = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 36);
  return clean || `${prefix}-${Date.now()}`;
}

export function validateDepartmentInput(payload: unknown): {
  department_id: string;
  name: string;
  description: string;
} {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }
  const raw = payload as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) {
    throw new HttpError(400, "VALIDATION_ERROR", "Department / Team name is required.");
  }
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const department_id =
    typeof raw.department_id === "string" && raw.department_id.trim()
      ? raw.department_id.trim()
      : slugId("dept", name);
  return { department_id, name, description };
}

export function validateMemberInput(
  payload: unknown,
  organisationId: string
): SuccessionMember {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }
  const raw = payload as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  const role_title = typeof raw.role_title === "string" ? raw.role_title.trim() : "";
  const department_id =
    typeof raw.department_id === "string" ? raw.department_id.trim() : "";
  const designation: SuccessionMember["designation"] =
    raw.designation === "outgoing" ||
    raw.designation === "incoming" ||
    raw.designation === "coordinator"
      ? raw.designation
      : "coordinator";

  if (!name || !email || !role_title || !department_id) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "name, email, role_title, and department_id are required."
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "A valid email address is required."
    );
  }
  const member_id =
    typeof raw.member_id === "string" && raw.member_id.trim()
      ? raw.member_id.trim()
      : `${slugId("member", name)}-${randomUUID().slice(0, 6)}`;
  return {
    member_id,
    organisation_id: organisationId,
    name,
    email,
    role_title,
    designation,
    department_id,
    cognito_sub:
      typeof raw.cognito_sub === "string" && raw.cognito_sub.trim()
        ? raw.cognito_sub.trim()
        : null,
  };
}

export function validateRequirementInput(payload: unknown) {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }
  const raw = payload as Record<string, unknown>;
  const department_id =
    typeof raw.department_id === "string" ? raw.department_id.trim() : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const weight = Number(raw.weight);
  const critical = Boolean(raw.critical);
  const reviewDays =
    raw.review_interval_days === null || raw.review_interval_days === undefined || raw.review_interval_days === ""
      ? null
      : Number(raw.review_interval_days);

  if (!department_id || !title || !Number.isFinite(weight) || weight <= 0) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "department_id, title, and a positive weight are required."
    );
  }
  if (reviewDays !== null && (!Number.isFinite(reviewDays) || reviewDays <= 0)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "review_interval_days must be a positive number of days when provided."
    );
  }
  const requirement_id =
    typeof raw.requirement_id === "string" && raw.requirement_id.trim()
      ? raw.requirement_id.trim()
      : slugId("req", title);
  return {
    requirement_id,
    department_id,
    title,
    description,
    weight,
    critical,
    handover_id:
      typeof raw.handover_id === "string" && raw.handover_id.trim()
        ? raw.handover_id.trim()
        : null,
    review_interval_days: reviewDays,
    requires_coordinator_approval: Boolean(raw.requires_coordinator_approval),
  };
}

export function validateProcessInput(payload: unknown) {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new HttpError(400, "INVALID_PAYLOAD", "Request body must be a JSON object.");
  }
  const raw = payload as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const department_id =
    typeof raw.department_id === "string" ? raw.department_id.trim() : "";
  const responsible_member_id =
    typeof raw.responsible_member_id === "string"
      ? raw.responsible_member_id.trim()
      : "";
  const assigned_successor_id =
    typeof raw.assigned_successor_id === "string" &&
    raw.assigned_successor_id.trim()
      ? raw.assigned_successor_id.trim()
      : null;
  const required_requirement_ids = Array.isArray(raw.required_requirement_ids)
    ? raw.required_requirement_ids.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    : [];

  if (!name || !department_id || !responsible_member_id) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "name, department_id, and responsible_member_id are required."
    );
  }
  const process_id =
    typeof raw.process_id === "string" && raw.process_id.trim()
      ? raw.process_id.trim()
      : slugId("proc", name);

  return {
    process_id,
    name,
    description,
    department_id,
    responsible_member_id,
    assigned_successor_id,
    required_requirement_ids,
  };
}
