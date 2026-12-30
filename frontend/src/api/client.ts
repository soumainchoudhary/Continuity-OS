import { getAuthToken, setLocalToken } from "../auth/cognito";
import { appConfig } from "../auth/config";
import { assertSecureAwsApiBaseUrl } from "../security/guards";
import type {
  AiExitInterviewRequest,
  AiExitInterviewResponse,
  AiSummaryOutput,
  AppMode,
  Attachment,
  AuditReport,
  CreateOrUpdateHandoverInput,
  Department,
  Handover,
  HandoverDetailResponse,
  KnowledgeRequirementView,
  OperationalProcess,
  ReadinessReport,
  SimulationRequest,
  SimulationResult,
  SimulatorContextResponse,
  SuccessionMember,
  WorkspaceMetadata,
  WorkspacePresetId,
  WorkspacePresetSummary,
} from "../types/api";

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

let activeMode: AppMode = appConfig.mode;
let unauthorizedHandler: (() => void) | null = null;

export function setActiveApiMode(mode: AppMode) {
  activeMode = mode;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  if (activeMode === "aws") {
    assertSecureAwsApiBaseUrl(appConfig.apiBaseUrl);
  }

  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (requireAuth) {
    const token = await getAuthToken(activeMode);
    if (!token) {
      throw new ApiRequestError(401, "UNAUTHORIZED", "Authentication session expired.");
    }
    headers.set("Authorization", `Bearer ${token}`);
  }

  const method = (options.method ?? "GET").toUpperCase();
  const maxAttempts = method === "GET" ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await fetch(`${appConfig.apiBaseUrl}${path}`, {
      ...options,
      headers,
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });

    const text = await res.text();
    let body: { error?: string; message?: string } | null = null;
    if (text) {
      try {
        body = JSON.parse(text) as { error?: string; message?: string };
      } catch {
        body = null;
      }
    }

    if (res.status === 401 && requireAuth) {
      setLocalToken(null);
      unauthorizedHandler?.();
    }

    if (!res.ok) {
      const transientProxyError = res.status >= 500 && !body && attempt < maxAttempts;
      if (transientProxyError) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        continue;
      }
      const fallbackMsg =
        res.status >= 500 && !body && activeMode === "local"
          ? "Backend server unreachable on port 4000."
          : `Request failed (${res.status})`;
      throw new ApiRequestError(
        res.status,
        body?.error ?? `HTTP_${res.status}`,
        body?.message ?? fallbackMsg
      );
    }
    return body as T;
  }

  throw new ApiRequestError(500, "HTTP_500", "Request failed (500)");
}

export const apiClient = {
  health() {
    return apiRequest<{
      status: string;
      mode: AppMode;
      bedrockEnabled: boolean;
      timestamp: string;
    }>("/health", {}, false);
  },

  listLocalAccounts() {
    if (import.meta.env.PROD || activeMode === "aws") {
      return Promise.reject(
        new ApiRequestError(403, "FORBIDDEN", "Local accounts are disabled in AWS production builds.")
      );
    }
    return apiRequest<{ accounts: SuccessionMember[]; mode: "local" }>(
      "/auth/local-accounts",
      {},
      false
    );
  },

  async localLogin(memberId: string) {
    if (import.meta.env.PROD || activeMode === "aws") {
      throw new ApiRequestError(403, "FORBIDDEN", "Local login is disabled in AWS production builds.");
    }
    const res = await apiRequest<{
      token: string;
      user: SuccessionMember;
      mode: "local";
    }>(
      "/auth/local-login",
      {
        method: "POST",
        body: JSON.stringify({ memberId }),
      },
      false
    );
    setLocalToken(res.token);
    return res;
  },

  listLocalPresets() {
    if (import.meta.env.PROD || activeMode === "aws") {
      return Promise.reject(
        new ApiRequestError(403, "FORBIDDEN", "Local presets are disabled in AWS production builds.")
      );
    }
    return apiRequest<{
      active_organisation_id: string;
      presets: WorkspacePresetSummary[];
    }>("/auth/local-presets", {}, false);
  },

  async switchLocalPreset(presetId: WorkspacePresetId) {
    if (import.meta.env.PROD || activeMode === "aws") {
      throw new ApiRequestError(403, "FORBIDDEN", "Local presets are disabled in AWS production builds.");
    }
    setLocalToken(null);
    return apiRequest<{
      accounts: SuccessionMember[];
      workspace: WorkspaceMetadata;
      mode: "local";
    }>(
      "/auth/local-preset",
      {
        method: "POST",
        body: JSON.stringify({ presetId }),
      },
      false
    );
  },

  me() {
    return apiRequest<{
      user: SuccessionMember & { userId: string };
      members: SuccessionMember[];
      workspace: WorkspaceMetadata;
      mode: AppMode;
    }>("/auth/me");
  },

  getAuditExport() {
    return apiRequest<AuditReport>("/audit-export");
  },

  exportMyData() {
    return apiRequest<Record<string, unknown>>("/privacy/export");
  },

  eraseMyData() {
    return apiRequest<{ deleted: boolean; member_id: string; anonymised_at: string }>(
      "/privacy/me",
      { method: "DELETE" }
    );
  },

  upsertDepartment(payload: { department_id?: string; name: string; description: string }) {
    return apiRequest<Department>("/admin/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  upsertMember(payload: {
    member_id?: string;
    name: string;
    email: string;
    role_title: string;
    designation: "outgoing" | "incoming" | "coordinator";
    department_id: string;
  }) {
    return apiRequest<SuccessionMember>("/admin/members", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  upsertRequirement(payload: {
    requirement_id?: string;
    department_id: string;
    title: string;
    description: string;
    weight: number;
    critical: boolean;
    review_interval_days?: number | null;
    requires_coordinator_approval?: boolean;
  }) {
    return apiRequest<KnowledgeRequirementView>("/admin/requirements", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  upsertProcess(payload: {
    process_id?: string;
    name: string;
    description: string;
    department_id: string;
    responsible_member_id: string;
    assigned_successor_id: string | null;
    required_requirement_ids: string[];
  }) {
    return apiRequest<OperationalProcess>("/admin/processes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteAdminEntity(
    entity: "departments" | "members" | "requirements" | "processes",
    id: string
  ) {
    return apiRequest<{ deleted: boolean; id: string }>(
      `/admin/${entity}/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  },

  toggleHandoverTask(
    handoverId: string,
    taskId: string,
    status: "Pending" | "In Progress" | "Blocked" | "Done"
  ) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/tasks/${encodeURIComponent(taskId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }
    );
  },

  getReadiness(departmentId?: string) {
    const qs = departmentId
      ? `?departmentId=${encodeURIComponent(departmentId)}`
      : "";
    return apiRequest<ReadinessReport>(`/readiness${qs}`);
  },

  async getRequirements(departmentId?: string) {
    const qs = departmentId
      ? `?departmentId=${encodeURIComponent(departmentId)}`
      : "";
    const res = await apiRequest<{ requirements: KnowledgeRequirementView[] }>(
      `/requirements${qs}`
    );
    return res.requirements;
  },

  getSimulatorContext() {
    return apiRequest<SimulatorContextResponse>("/simulator/context");
  },

  runGraduationSimulation(req: SimulationRequest) {
    return apiRequest<SimulationResult>("/simulator/run", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },

  listHandovers(role: "incoming" | "outgoing" | "audit") {
    return apiRequest<Handover[]>(`/handovers?role=${role}`);
  },

  getHandoverDetail(handoverId: string) {
    return apiRequest<HandoverDetailResponse>(
      `/handovers/${encodeURIComponent(handoverId)}`
    );
  },

  createHandover(input: CreateOrUpdateHandoverInput) {
    return apiRequest<Handover>("/handovers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateHandover(handoverId: string, input: CreateOrUpdateHandoverInput) {
    return apiRequest<Handover>(`/handovers/${encodeURIComponent(handoverId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  shareHandover(handoverId: string, recipientUserIds: string[]) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/share`,
      {
        method: "POST",
        body: JSON.stringify({ recipient_user_ids: recipientUserIds }),
      }
    );
  },

  acknowledgeHandover(handoverId: string) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/acknowledge`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  requestChangesHandover(handoverId: string, comment?: string) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/request-changes`,
      { method: "POST", body: JSON.stringify({ comment }) }
    );
  },

  approveHandover(handoverId: string) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/approve`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  archiveHandover(handoverId: string) {
    return apiRequest<Handover>(
      `/handovers/${encodeURIComponent(handoverId)}/archive`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  deleteDraftHandover(handoverId: string) {
    return apiRequest<{ deleted: boolean; handover_id: string }>(
      `/handovers/${encodeURIComponent(handoverId)}`,
      { method: "DELETE" }
    );
  },

  requestAiSummary(handoverId: string) {
    return apiRequest<AiSummaryOutput>(
      `/handovers/${encodeURIComponent(handoverId)}/ai-summary`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  submitAiExitInterviewTurn(
    handoverId: string,
    payload: AiExitInterviewRequest
  ) {
    return apiRequest<AiExitInterviewResponse>(
      `/handovers/${encodeURIComponent(handoverId)}/ai-interview`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  createAttachmentUpload(
    handoverId: string,
    payload: {
      file_name: string;
      content_type: string;
      size_bytes: number;
      content_base64?: string;
    }
  ) {
    return apiRequest<{ attachment: Attachment; upload_url: string }>(
      `/handovers/${encodeURIComponent(handoverId)}/attachments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  commitAttachmentUpload(handoverId: string, attachmentId: string) {
    return apiRequest<{ attachment: Attachment }>(
      `/handovers/${encodeURIComponent(handoverId)}/attachments/${encodeURIComponent(attachmentId)}/commit`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  getAttachmentDownload(handoverId: string, attachmentId: string) {
    return apiRequest<{ download_url: string; attachment: Attachment }>(
      `/handovers/${encodeURIComponent(handoverId)}/attachments/${encodeURIComponent(attachmentId)}`
    );
  },
};
