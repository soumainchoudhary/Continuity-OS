import { randomUUID } from "node:crypto";
import { detectBlockedSecrets } from "../domain/aiValidation";
import {
  assertCanAcknowledgeHandover,
  assertCanApproveHandover,
  assertCanArchiveHandover,
  assertCanEditHandover,
  assertCanReadHandover,
  assertCanRequestChanges,
  assertCanShareHandover,
} from "../domain/authorization";
import { runGraduationSimulation } from "../domain/graduationSimulator";
import {
  calculateReadinessReport,
  resolveRequirementViews,
} from "../domain/knowledgeDebt";
import {
  assertValidStatusTransition,
  validateDepartmentInput,
  validateDraftInput,
  validateMemberInput,
  validateProcessInput,
  validateReadyToShare,
  validateRequirementInput,
  validateSimulationRequest,
} from "../domain/validation";
import { emitStructuredLog } from "../observability/logger";
import type { MemoryDataStore } from "../repositories/memoryStore";
import { buildWorkspacePreset } from "../repositories/presets";
import type { ContinuityDataStore } from "../repositories/store";
import { AttachmentService } from "../services/attachmentService";
import { AuthService } from "../services/authService";
import { BedrockAiService } from "../services/bedrockService";
import {
  AwsCognitoProvisioner,
  type CognitoUserProvisioner,
} from "../services/cognitoProvisioner";
import {
  HttpError,
  type AppMode,
  type AuditReport,
  type CreateAttachmentInput,
  type Handover,
  type HandoverStatus,
  type WorkspacePresetId,
} from "../types/domain";

export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  headers: Record<string, string | undefined>;
  body: unknown;
  requestId?: string;
  gatewayClaims?: Record<string, unknown>;
}

export interface ApiResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: unknown;
  rawBuffer?: Buffer;
}

export interface ApiDependencies {
  mode: AppMode;
  bedrockEnabled: boolean;
  store: ContinuityDataStore;
  auth: AuthService;
  attachments: AttachmentService;
  ai: BedrockAiService;
  cognito?: CognitoUserProvisioner;
}

export function createApiDependencies(params: {
  mode: AppMode;
  bedrockEnabled: boolean;
  store: ContinuityDataStore;
  ai?: BedrockAiService;
  cognito?: CognitoUserProvisioner;
}): ApiDependencies {
  return {
    mode: params.mode,
    bedrockEnabled: params.bedrockEnabled,
    store: params.store,
    auth: new AuthService(params.mode, params.store),
    attachments: new AttachmentService(params.mode, params.store),
    ai: params.ai ?? new BedrockAiService(params.bedrockEnabled),
    cognito: params.cognito ?? new AwsCognitoProvisioner(params.mode),
  };
}

function getHeader(
  headers: Record<string, string | undefined>,
  name: string
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function json(
  statusCode: number,
  body: unknown,
  extraHeaders?: Record<string, string>
): ApiResponse {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      ...extraHeaders,
    },
    body,
  };
}

function paginateItems<T>(
  items: T[],
  limitParam?: string,
  cursorParam?: string
): { page: T[]; headers: Record<string, string> } {
  const headers: Record<string, string> = {
    "x-total-count": String(items.length),
  };
  if (!limitParam) {
    return { page: items, headers };
  }
  const parsedLimit = Number(limitParam);
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(200, Math.floor(parsedLimit)))
    : 50;
  const parsedCursor = cursorParam ? Number(cursorParam) : 0;
  const offset =
    Number.isFinite(parsedCursor) && parsedCursor >= 0
      ? Math.floor(parsedCursor)
      : 0;
  const page = items.slice(offset, offset + limit);
  if (offset + limit < items.length) {
    headers["x-next-cursor"] = String(offset + limit);
  }
  return { page, headers };
}

async function assertKnownOrganisationFields(
  store: ContinuityDataStore,
  options: {
    requirementIds?: string[];
    recipientIds?: string[];
    senderUserId?: string;
  }
): Promise<void> {
  if (options.requirementIds && options.requirementIds.length > 0) {
    const snap = await store.loadSuccessionSnapshot();
    const validReqs = new Set(snap.requirements.map((r) => r.requirement_id));
    const unknown = options.requirementIds.filter((id) => !validReqs.has(id));
    if (unknown.length > 0) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `Unknown requirement_id(s): ${unknown.join(", ")}`
      );
    }
  }
  if (options.recipientIds && options.recipientIds.length > 0) {
    const members = await store.listMembers();
    const validMembers = new Set<string>();
    for (const m of members) {
      validMembers.add(m.member_id);
      if (m.cognito_sub) validMembers.add(m.cognito_sub);
    }
    const invalid = options.recipientIds.filter((id) => !validMembers.has(id));
    if (invalid.length > 0) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "Recipient must be an authorized member of the organisation."
      );
    }
    if (
      options.senderUserId &&
      options.recipientIds.includes(options.senderUserId)
    ) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "Sender cannot assign themselves as the successor."
      );
    }
  }
}

export async function handleApiRequest(
  req: ApiRequest,
  deps: ApiDependencies
): Promise<ApiResponse> {
  const startedAt = Date.now();
  const requestId = req.requestId || getHeader(req.headers, "x-request-id") || randomUUID();
  const method = req.method.toUpperCase();
  const pathOnly = req.path.split("?")[0] ?? "/";
  const normalizedPath =
    pathOnly.replace(/^\/api(?=\/|$)/, "").replace(/\/+$/, "") || "/";

  const finalize = (res: ApiResponse): ApiResponse => {
    const mergedHeaders = {
      ...(res.headers ?? {}),
      "x-request-id": requestId,
    };
    if (process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LOG_REQUESTS === "true") {
      emitStructuredLog(res.statusCode >= 500 ? "error" : "info", "api_request", {
        requestId,
        method,
        path: normalizedPath,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      });
    }
    return { ...res, headers: mergedHeaders };
  };

  const routeRequest = async (): Promise<ApiResponse> => {
    if (method === "OPTIONS") {
      return { statusCode: 204, body: null };
    }

    if (method === "GET" && normalizedPath === "/health") {
      return json(200, {
        status: "ok",
        mode: deps.mode,
        bedrockEnabled: deps.bedrockEnabled,
        timestamp: new Date().toISOString(),
      });
    }

    if (method === "GET" && normalizedPath === "/ready") {
      try {
        const [meta, members] = await Promise.all([
          deps.store.getWorkspaceMeta(),
          deps.store.listMembers(),
        ]);
        return json(200, {
          status: "ready",
          mode: deps.mode,
          organisation_id: meta.organisation_id,
          member_count: members.length,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        emitStructuredLog("error", "readiness_check_failed", {
          requestId,
          error: err instanceof Error ? err.message : String(err),
        });
        return json(503, {
          error: "NOT_READY",
          message: "Datastore readiness check failed.",
        });
      }
    }

    if (method === "GET" && normalizedPath === "/auth/local-accounts") {
      if (deps.mode !== "local") {
        throw new HttpError(403, "FORBIDDEN", "Local accounts disabled in AWS mode.");
      }
      return json(200, {
        accounts: await deps.store.listMembers(),
        mode: "local",
      });
    }

    if (method === "POST" && normalizedPath === "/auth/local-login") {
      if (deps.mode !== "local") {
        throw new HttpError(403, "FORBIDDEN", "Local login disabled in AWS mode.");
      }
      if (getHeader(req.headers, "authorization")) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Sign out before signing in as another member."
        );
      }
      const body = (req.body ?? {}) as { memberId?: string };
      const members = await deps.store.listMembers();
      const member = members.find((m) => m.member_id === body.memberId);
      if (!member) {
        throw new HttpError(404, "NOT_FOUND", "Fictional demo member not found.");
      }
      const token = deps.auth.signLocalToken(member);
      return json(200, { token, user: member, mode: "local" });
    }

    if (method === "GET" && normalizedPath === "/auth/local-presets") {
      if (deps.mode !== "local") {
        throw new HttpError(403, "FORBIDDEN", "Local presets disabled in AWS mode.");
      }
      const meta = await deps.store.getWorkspaceMeta();
      const presetIds: WorkspacePresetId[] = [
        "devops-bus-factor",
        "msp-client-transitions",
        "plant-lab-compliance",
        "aster-society",
      ];
      return json(200, {
        active_organisation_id: meta.organisation_id,
        presets: presetIds.map((id) => {
          const p = buildWorkspacePreset(id);
          return {
            preset_id: p.preset_id,
            label: p.label,
            organisation_id: p.organisation_id,
            organisation_name: p.organisation_name,
            domain: p.domain,
          };
        }),
      });
    }

    if (method === "POST" && normalizedPath === "/auth/local-preset") {
      if (deps.mode !== "local" || !deps.store.switchLocalPreset) {
        throw new HttpError(403, "FORBIDDEN", "Local presets disabled in AWS mode.");
      }
      if (getHeader(req.headers, "authorization")) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Sign out before switching to another service workspace."
        );
      }
      const body = (req.body ?? {}) as { presetId?: WorkspacePresetId };
      const validIds: WorkspacePresetId[] = [
        "devops-bus-factor",
        "msp-client-transitions",
        "plant-lab-compliance",
        "aster-society",
      ];
      if (!body.presetId || !validIds.includes(body.presetId)) {
        throw new HttpError(400, "VALIDATION_ERROR", "Valid presetId is required.");
      }
      const { snapshot } = await deps.store.switchLocalPreset(body.presetId);
      return json(200, {
        accounts: snapshot.members,
        workspace: {
          organisation_id: snapshot.organisationId,
          organisation_name: snapshot.organisationName,
          domain: snapshot.domain,
        },
        mode: "local",
      });
    }

    // Authenticated routes
    const caller = await deps.auth.authenticateBearer(
      getHeader(req.headers, "authorization"),
      req.gatewayClaims
    );
    const memberProfile = await deps.store.authorizeMember(caller);
    const workspaceMeta = await deps.store.getWorkspaceMeta();

    if (method === "GET" && normalizedPath === "/auth/me") {
      return json(200, {
        user: {
          userId: caller.userId,
          member_id: memberProfile.member_id,
          name: memberProfile.name,
          email: memberProfile.email,
          role_title: memberProfile.role_title,
          designation: memberProfile.designation,
          department_id: memberProfile.department_id,
        },
        members: await deps.store.listMembers(),
        workspace: workspaceMeta,
        mode: deps.mode,
      });
    }

    // Knowledge Debt & Requirements
    if (method === "GET" && normalizedPath === "/readiness") {
      const deptId = req.query.departmentId;
      const snapshot = await deps.store.loadSuccessionSnapshot(deptId);
      const scopedDepts = deptId
        ? snapshot.departments.filter((d) => d.department_id === deptId)
        : snapshot.departments;
      return json(
        200,
        calculateReadinessReport({
          organisationId: snapshot.organisationId,
          organisationName: snapshot.organisationName,
          departments: scopedDepts,
          requirements: snapshot.requirements,
          handovers: snapshot.handovers,
        })
      );
    }

    if (method === "GET" && normalizedPath === "/requirements") {
      const deptId = req.query.departmentId;
      const snapshot = await deps.store.loadSuccessionSnapshot(deptId);
      return json(200, {
        organisation_id: snapshot.organisationId,
        organisation_name: snapshot.organisationName,
        requirements: resolveRequirementViews({
          departments: snapshot.departments,
          requirements: snapshot.requirements,
          handovers: snapshot.handovers,
        }),
      });
    }

    // Graduation Impact Simulator
    if (method === "GET" && normalizedPath === "/simulator/context") {
      const snapshot = await deps.store.loadSuccessionSnapshot();
      return json(200, {
        organisation_id: snapshot.organisationId,
        organisation_name: snapshot.organisationName,
        domain: snapshot.domain,
        departments: snapshot.departments,
        members: snapshot.members,
        processes: snapshot.processes,
      });
    }

    // Compliance & Transition Audit Export (Coordinators only)
    if (method === "GET" && normalizedPath === "/audit-export") {
      if (memberProfile.designation !== "coordinator") {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Only workspace coordinators can export the organisation audit trail."
        );
      }
      const snapshot = await deps.store.loadSuccessionSnapshot();
      const report = calculateReadinessReport({
        organisationId: snapshot.organisationId,
        organisationName: snapshot.organisationName,
        departments: snapshot.departments,
        requirements: snapshot.requirements,
        handovers: snapshot.handovers,
      });
      const reqViews = resolveRequirementViews({
        departments: snapshot.departments,
        requirements: snapshot.requirements,
        handovers: snapshot.handovers,
      });
      const memberById = new Map<string, string>();
      for (const m of snapshot.members) {
        memberById.set(m.member_id, m.name);
        if (m.cognito_sub) memberById.set(m.cognito_sub, m.name);
      }

      const attachmentAndActivity: Array<{
        id: string;
        count: number;
        events: Awaited<ReturnType<typeof deps.store.listActivityByHandover>>;
      }> = [];
      const BATCH_SIZE = 10;
      for (let i = 0; i < snapshot.handovers.length; i += BATCH_SIZE) {
        const chunk = snapshot.handovers.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          chunk.map(async (h) => ({
            id: h.handover_id,
            count: (await deps.store.listAttachmentsByHandover(h.handover_id)).filter(
              (a) => a.status === "Committed"
            ).length,
            events: await deps.store.listActivityByHandover(h.handover_id),
          }))
        );
        attachmentAndActivity.push(...batchResults);
      }
      const countMap = new Map(attachmentAndActivity.map((c) => [c.id, c.count]));
      const allEvents = attachmentAndActivity
        .flatMap((c) => c.events)
        .sort((a, b) => b.event_timestamp.localeCompare(a.event_timestamp));

      const auditReport: AuditReport = {
        generated_at: new Date().toISOString(),
        organisation_id: snapshot.organisationId,
        organisation_name: snapshot.organisationName,
        domain: snapshot.domain,
        overall_readiness: report.overall_readiness,
        knowledge_debt: report.knowledge_debt,
        risk_level: report.risk_level,
        requirements: reqViews.map((rv) => ({
          requirement_id: rv.requirement_id,
          title: rv.title,
          department_name: rv.department_name,
          weight: rv.weight,
          critical: rv.critical,
          review_interval_days: rv.review_interval_days ?? null,
          status: rv.status,
          last_acknowledged_at: rv.last_acknowledged_at ?? null,
          expires_at: rv.expires_at ?? null,
          is_stale: Boolean(rv.is_stale),
          resolved_handover_id: rv.resolved_handover_id,
        })),
        handovers: snapshot.handovers.map((h) => ({
          handover_id: h.handover_id,
          title: h.title,
          status: h.status,
          sender_name: memberById.get(h.sender_user_id) ?? h.sender_user_id,
          recipient_names: h.recipient_user_ids.map(
            (id) => memberById.get(id) ?? id
          ),
          requirement_ids: h.requirement_ids ?? [],
          shared_at: h.shared_at,
          acknowledged_at: h.acknowledged_at,
          acknowledged_by: h.acknowledged_by
            ? memberById.get(h.acknowledged_by) ?? h.acknowledged_by
            : null,
          coordinator_approved_at: h.coordinator_approved_at ?? null,
          coordinator_approved_by: h.coordinator_approved_by
            ? memberById.get(h.coordinator_approved_by) ?? h.coordinator_approved_by
            : null,
          committed_attachments: countMap.get(h.handover_id) ?? 0,
        })),
        activity_events: allEvents,
      };
      return json(200, auditReport);
    }

    // GDPR / CCPA Self-Service Data Export & Erasure
    if (method === "GET" && normalizedPath === "/privacy/export") {
      const idVariants = Array.from(
        new Set([caller.userId, memberProfile.member_id])
      );
      const outgoingLists = await Promise.all(
        idVariants.map((id) => deps.store.listHandoversBySender(id))
      );
      const incomingLists = await Promise.all(
        idVariants.flatMap((id) =>
          (["Shared", "Acknowledged", "Archived"] as const).map((st) =>
            deps.store.listHandoversByRecipient(id, st)
          )
        )
      );
      const handovers = Array.from(
        new Map(
          [...outgoingLists.flat(), ...incomingLists.flat()].map((h) => [
            h.handover_id,
            h,
          ])
        ).values()
      );
      return json(200, {
        exported_at: new Date().toISOString(),
        member: memberProfile,
        workspace: workspaceMeta,
        handovers,
      });
    }

    if (method === "DELETE" && normalizedPath === "/privacy/me") {
      if (memberProfile.designation === "coordinator") {
        const allMembers = await deps.store.listMembers();
        const otherCoordinator = allMembers.some(
          (m) =>
            m.member_id !== memberProfile.member_id &&
            m.designation === "coordinator" &&
            !m.email.endsWith("@redacted.invalid")
        );
        if (!otherCoordinator) {
          throw new HttpError(
            409,
            "CONFLICT",
            "Assign another workspace coordinator before deleting the last coordinator account."
          );
        }
      }
      const originalEmail = memberProfile.email;
      const anonymised = await deps.store.upsertMember({
        ...memberProfile,
        name: "Deleted User",
        email: `deleted+${memberProfile.member_id}@redacted.invalid`,
        role_title: "Former Member",
        cognito_sub: null,
      });
      await deps.cognito?.disableUser(originalEmail);
      return json(200, {
        deleted: true,
        member_id: anonymised.member_id,
        anonymised_at: new Date().toISOString(),
      });
    }

    // Admin Workspace Configuration (Coordinators only)
    const adminMatch = normalizedPath.match(
      /^\/admin\/(departments|members|requirements|processes)$/
    );
    if (adminMatch && method === "POST") {
      if (memberProfile.designation !== "coordinator") {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Only workspace coordinators can modify organisation configuration."
        );
      }
      const entity = adminMatch[1];
      if (entity === "departments") {
        const dept = validateDepartmentInput(req.body);
        return json(200, await deps.store.upsertDepartment(dept));
      }
      if (entity === "members") {
        const member = validateMemberInput(
          req.body,
          workspaceMeta.organisation_id
        );
        const snap = await deps.store.loadSuccessionSnapshot();
        if (!snap.departments.some((d) => d.department_id === member.department_id)) {
          throw new HttpError(400, "VALIDATION_ERROR", "Unknown department_id.");
        }
        const duplicateEmail = snap.members.find(
          (m) =>
            m.member_id !== member.member_id &&
            m.email.toLowerCase() === member.email.toLowerCase()
        );
        if (duplicateEmail) {
          throw new HttpError(
            409,
            "CONFLICT",
            "A member with this email already exists in the workspace."
          );
        }
        if (deps.mode === "aws" && !member.cognito_sub && deps.cognito) {
          const provisionedSub = await deps.cognito.ensureUser(
            member.email,
            member.name
          );
          if (provisionedSub) {
            member.cognito_sub = provisionedSub;
          }
        }
        return json(200, await deps.store.upsertMember(member));
      }
      if (entity === "requirements") {
        const reqItem = validateRequirementInput(req.body);
        const snap = await deps.store.loadSuccessionSnapshot();
        if (!snap.departments.some((d) => d.department_id === reqItem.department_id)) {
          throw new HttpError(400, "VALIDATION_ERROR", "Unknown department_id.");
        }
        return json(200, await deps.store.upsertRequirement(reqItem));
      }
      if (entity === "processes") {
        const proc = validateProcessInput(req.body);
        const snap = await deps.store.loadSuccessionSnapshot();
        if (!snap.departments.some((d) => d.department_id === proc.department_id)) {
          throw new HttpError(400, "VALIDATION_ERROR", "Unknown department_id.");
        }
        if (!snap.members.some((m) => m.member_id === proc.responsible_member_id)) {
          throw new HttpError(400, "VALIDATION_ERROR", "Unknown responsible_member_id.");
        }
        if (
          proc.assigned_successor_id &&
          !snap.members.some((m) => m.member_id === proc.assigned_successor_id)
        ) {
          throw new HttpError(400, "VALIDATION_ERROR", "Unknown assigned_successor_id.");
        }
        const validReqIds = new Set(snap.requirements.map((r) => r.requirement_id));
        const badReqs = proc.required_requirement_ids.filter(
          (id) => !validReqIds.has(id)
        );
        if (badReqs.length > 0) {
          throw new HttpError(
            400,
            "VALIDATION_ERROR",
            `Unknown required_requirement_ids: ${badReqs.join(", ")}`
          );
        }
        return finalize(json(200, await deps.store.upsertProcess(proc)));
      }
    }

    const adminDeleteMatch = normalizedPath.match(
      /^\/admin\/(departments|members|requirements|processes)\/([^/]+)$/
    );
    if (adminDeleteMatch && method === "DELETE") {
      if (memberProfile.designation !== "coordinator") {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Only workspace coordinators can modify organisation configuration."
        );
      }
      const entity = adminDeleteMatch[1];
      const entityId = decodeURIComponent(adminDeleteMatch[2]);
      const snap = await deps.store.loadSuccessionSnapshot();

      if (entity === "departments") {
        if (
          snap.members.some((m) => m.department_id === entityId) ||
          snap.requirements.some((r) => r.department_id === entityId) ||
          snap.processes.some((p) => p.department_id === entityId)
        ) {
          throw new HttpError(
            409,
            "CONFLICT",
            "Remove members, requirements, and processes in this unit before deleting it."
          );
        }
        await deps.store.deleteDepartment(entityId);
        return finalize(json(200, { deleted: true, id: entityId }));
      }

      if (entity === "members") {
        if (entityId === memberProfile.member_id) {
          throw new HttpError(
            409,
            "CONFLICT",
            "Coordinators cannot delete their own active member profile here."
          );
        }
        if (snap.processes.some((p) => p.responsible_member_id === entityId)) {
          throw new HttpError(
            409,
            "CONFLICT",
            "Reassign operational processes owned by this member before deleting."
          );
        }
        await deps.store.deleteMember(entityId);
        return finalize(json(200, { deleted: true, id: entityId }));
      }

      if (entity === "requirements") {
        if (
          snap.processes.some((p) => p.required_requirement_ids.includes(entityId))
        ) {
          throw new HttpError(
            409,
            "CONFLICT",
            "Unlink this requirement from operational processes before deleting."
          );
        }
        await deps.store.deleteRequirement(entityId);
        return finalize(json(200, { deleted: true, id: entityId }));
      }

      if (entity === "processes") {
        await deps.store.deleteProcess(entityId);
        return finalize(json(200, { deleted: true, id: entityId }));
      }
    }

    if (method === "POST" && normalizedPath === "/simulator/run") {
      const input = validateSimulationRequest(req.body);
      const snapshot = await deps.store.loadSuccessionSnapshot();
      return json(
        200,
        runGraduationSimulation({
          organisationId: snapshot.organisationId,
          organisationName: snapshot.organisationName,
          departments: snapshot.departments,
          members: snapshot.members,
          requirements: snapshot.requirements,
          processes: snapshot.processes,
          handovers: snapshot.handovers,
          departingMemberIds: input.departing_member_ids,
          departmentId: input.department_id,
        })
      );
    }

    // Handovers List & Create
    if (normalizedPath === "/handovers") {
      if (method === "GET") {
        const role =
          req.query.role === "audit"
            ? "audit"
            : req.query.role === "incoming"
              ? "incoming"
              : "outgoing";
        const status = req.query.status as HandoverStatus | undefined;

        if (role === "audit") {
          if (memberProfile.designation !== "coordinator") {
            throw new HttpError(
              403,
              "FORBIDDEN",
              "Only workspace coordinators can view the compliance audit queue."
            );
          }
          const acked = await deps.store.listHandoversByStatus("Acknowledged");
          const sorted = acked.sort(
            (a, b) =>
              Number(Boolean(a.coordinator_approved_at)) -
              Number(Boolean(b.coordinator_approved_at))
          );
          const { page, headers } = paginateItems(
            sorted,
            req.query.limit,
            req.query.cursor
          );
          return finalize(json(200, page, headers));
        }

        if (role === "incoming") {
          if (status === "Draft") return finalize(json(200, []));
          const statusesToLoad: HandoverStatus[] = status
            ? [status]
            : ["Shared", "Acknowledged"];
          const idVariants = Array.from(
            new Set([caller.userId, memberProfile.member_id])
          );
          const merged = new Map<string, Handover>();
          for (const uid of idVariants) {
            for (const st of statusesToLoad) {
              for (const item of await deps.store.listHandoversByRecipient(uid, st)) {
                merged.set(item.handover_id, item);
              }
            }
          }
          const sorted = Array.from(merged.values()).sort((a, b) =>
            b.updated_at.localeCompare(a.updated_at)
          );
          const { page, headers } = paginateItems(
            sorted,
            req.query.limit,
            req.query.cursor
          );
          return finalize(json(200, page, headers));
        }

        const outgoing = await deps.store.listHandoversBySender(caller.userId, status);
        const { page, headers } = paginateItems(
          outgoing,
          req.query.limit,
          req.query.cursor
        );
        return finalize(json(200, page, headers));
      }

      if (method === "POST") {
        const input = validateDraftInput(req.body ?? {});
        await assertKnownOrganisationFields(deps.store, {
          requirementIds: input.requirement_ids,
          recipientIds: input.recipient_user_ids,
          senderUserId: caller.userId,
        });
        const now = new Date().toISOString();
        const handover: Handover = {
          handover_id: randomUUID(),
          organisation_id: workspaceMeta.organisation_id,
          title: input.title ?? "",
          description: input.description ?? "",
          category: input.category,
          priority: input.priority ?? "Medium",
          sender_user_id: caller.userId,
          recipient_user_ids: input.recipient_user_ids ?? [],
          status: "Draft",
          context: input.context ?? "",
          completed_work: input.completed_work ?? [],
          pending_tasks: input.pending_tasks ?? [],
          blockers: input.blockers ?? [],
          decisions: input.decisions ?? [],
          references: input.references ?? [],
          requirement_ids: input.requirement_ids ?? [],
          created_at: now,
          updated_at: now,
          shared_at: null,
          acknowledged_at: null,
        };

        await deps.store.putHandover(handover);
        await deps.store.recordActivityEvent({
          handover_id: handover.handover_id,
          actor_user_id: caller.userId,
          event_type: "created",
        });
        return json(201, handover);
      }
    }

    // Single Handover Get & Patch
    const handoverMatch = normalizedPath.match(/^\/handovers\/([^/]+)$/);
    if (handoverMatch) {
      const handoverId = decodeURIComponent(handoverMatch[1]);

      if (method === "GET") {
        const handover = await deps.store.getHandoverById(handoverId);
        if (!handover) {
          throw new HttpError(404, "NOT_FOUND", "Handover not found.");
        }
        assertCanReadHandover(caller.userId, handover, memberProfile.designation);
        const [allAttachments, activity] = await Promise.all([
          deps.store.listAttachmentsByHandover(handoverId),
          deps.store.listActivityByHandover(handoverId),
        ]);
        const attachments = allAttachments.filter(
          (a) => a.status === "Committed"
        );
        return json(200, { handover, attachments, activity });
      }

      if (method === "PATCH") {
        const existing = await deps.store.getHandoverById(handoverId);
        if (!existing) {
          throw new HttpError(404, "NOT_FOUND", "Handover not found.");
        }
        assertCanEditHandover(caller.userId, existing);
        const input = validateDraftInput(req.body ?? {});
        await assertKnownOrganisationFields(deps.store, {
          requirementIds: input.requirement_ids,
          recipientIds: input.recipient_user_ids,
          senderUserId: caller.userId,
        });
        const expectedUpdatedAt = input.expectedUpdatedAt ?? existing.updated_at;
        const { expectedUpdatedAt: _ignored, ...fields } = input;
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          { ...fields, updated_at: new Date().toISOString() },
          expectedUpdatedAt
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "updated",
        });
        return json(200, updated);
      }

      if (method === "DELETE") {
        const existing = await deps.store.getHandoverById(handoverId);
        if (!existing) {
          throw new HttpError(404, "NOT_FOUND", "Handover not found.");
        }
        assertCanEditHandover(caller.userId, existing);
        await deps.store.deleteHandover(handoverId);
        return json(200, { deleted: true, handover_id: handoverId });
      }
    }

    // Per-Task Status Toggle (Sender while Draft, Recipient while Shared)
    const taskToggleMatch = normalizedPath.match(
      /^\/handovers\/([^/]+)\/tasks\/([^/]+)$/
    );
    if (taskToggleMatch && method === "PATCH") {
      const handoverId = decodeURIComponent(taskToggleMatch[1]);
      const taskId = decodeURIComponent(taskToggleMatch[2]);
      const existing = await deps.store.getHandoverById(handoverId);
      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Handover not found.");
      }
      const isSenderDraft =
        existing.status === "Draft" && existing.sender_user_id === caller.userId;
      const isRecipientShared =
        existing.status === "Shared" &&
        existing.recipient_user_ids.includes(caller.userId);
      if (!isSenderDraft && !isRecipientShared) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Only the sender (Draft) or assigned successor (Shared) can update task status."
        );
      }

      const body = (req.body ?? {}) as { status?: unknown };
      const validStatuses = new Set(["Pending", "In Progress", "Blocked", "Done"]);
      if (typeof body.status !== "string" || !validStatuses.has(body.status)) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "status must be Pending, In Progress, Blocked, or Done."
        );
      }

      const taskExists = existing.pending_tasks.some((t) => t.id === taskId);
      if (!taskExists) {
        throw new HttpError(404, "NOT_FOUND", "Pending task not found.");
      }

      const nextTasks = existing.pending_tasks.map((t) =>
        t.id === taskId
          ? { ...t, status: body.status as Handover["pending_tasks"][number]["status"] }
          : t
      );
      const updated = await deps.store.updateHandoverRecord(
        handoverId,
        { pending_tasks: nextTasks, updated_at: new Date().toISOString() },
        existing.updated_at
      );
      await deps.store.recordActivityEvent({
        handover_id: handoverId,
        actor_user_id: caller.userId,
        event_type: "updated",
        minimal_event_metadata: { task_id: taskId, task_status: body.status },
      });
      return finalize(json(200, updated));
    }

    // Handover Actions
    const actionMatch = normalizedPath.match(
      /^\/handovers\/([^/]+)\/(share|acknowledge|request-changes|approve|archive|ai-summary|ai-interview|attachments)$/
    );
    if (actionMatch && method === "POST") {
      const handoverId = decodeURIComponent(actionMatch[1]);
      const action = actionMatch[2];
      const existing = await deps.store.getHandoverById(handoverId);
      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Handover not found.");
      }

      if (action === "share") {
        assertCanShareHandover(caller.userId, existing);
        const body = (req.body ?? {}) as { recipient_user_ids?: unknown };
        const nextRecipients = Array.isArray(body.recipient_user_ids)
          ? body.recipient_user_ids.filter(
              (x): x is string => typeof x === "string" && x.trim().length > 0
            )
          : existing.recipient_user_ids;

        await assertKnownOrganisationFields(deps.store, {
          recipientIds: nextRecipients,
          senderUserId: caller.userId,
        });

        if (
          existing.status === "Shared" &&
          JSON.stringify(existing.recipient_user_ids) ===
            JSON.stringify(nextRecipients)
        ) {
          return json(200, existing);
        }

        assertValidStatusTransition(existing.status, "Shared");
        const candidate: Handover = {
          ...existing,
          recipient_user_ids: nextRecipients,
        };
        const validationErrors = validateReadyToShare(candidate);
        if (validationErrors.length > 0) {
          throw new HttpError(
            400,
            "VALIDATION_ERROR",
            "Handover is missing required fields before sharing.",
            validationErrors
          );
        }

        const now = new Date().toISOString();
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          {
            recipient_user_ids: nextRecipients,
            status: "Shared",
            shared_at: existing.shared_at ?? now,
            updated_at: now,
          },
          existing.updated_at
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "shared",
          minimal_event_metadata: { recipient_count: nextRecipients.length },
        });
        return json(200, updated);
      }

      if (action === "acknowledge") {
        assertCanAcknowledgeHandover(caller.userId, existing);
        if (existing.status === "Acknowledged" && existing.acknowledged_at) {
          return json(200, existing);
        }
        const now = new Date().toISOString();
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          {
            status: "Acknowledged",
            acknowledged_at: now,
            acknowledged_by: caller.userId,
            updated_at: now,
          },
          existing.updated_at
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "acknowledged",
        });
        return json(200, updated);
      }

      if (action === "request-changes") {
        assertCanRequestChanges(caller.userId, existing);
        assertValidStatusTransition(existing.status, "Draft");
        const body = (req.body ?? {}) as { comment?: unknown };
        const comment =
          typeof body.comment === "string" && body.comment.trim()
            ? body.comment.trim().slice(0, 500)
            : "Returned by successor for revisions.";
        const now = new Date().toISOString();
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          {
            status: "Draft",
            shared_at: null,
            review_comment: comment,
            updated_at: now,
          },
          existing.updated_at
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "changes_requested",
          minimal_event_metadata: { comment },
        });
        return json(200, updated);
      }

      if (action === "approve") {
        assertCanApproveHandover(caller.userId, memberProfile.designation, existing);
        if (existing.coordinator_approved_at) {
          return json(200, existing);
        }
        const now = new Date().toISOString();
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          {
            coordinator_approved_at: now,
            coordinator_approved_by: caller.userId,
            updated_at: now,
          },
          existing.updated_at
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "coordinator_approved",
        });
        return json(200, updated);
      }

      if (action === "archive") {
        assertCanArchiveHandover(caller.userId, existing);
        if (existing.status === "Archived") {
          return json(200, existing);
        }
        assertValidStatusTransition(existing.status, "Archived");
        const updated = await deps.store.updateHandoverRecord(
          handoverId,
          { status: "Archived", updated_at: new Date().toISOString() },
          existing.updated_at
        );
        await deps.store.recordActivityEvent({
          handover_id: handoverId,
          actor_user_id: caller.userId,
          event_type: "archived",
        });
        return json(200, updated);
      }

      if (action === "ai-summary") {
        assertCanReadHandover(caller.userId, existing, memberProfile.designation);
        if (
          req.query.force !== "true" &&
          existing.ai_summary &&
          existing.ai_summary_updated_at === existing.updated_at
        ) {
          return json(200, existing.ai_summary);
        }
        const summary = await deps.ai.generateSummary(existing);
        await deps.store
          .updateHandoverRecord(
            handoverId,
            { ai_summary: summary, ai_summary_updated_at: existing.updated_at },
            existing.updated_at
          )
          .catch(() => undefined);
        return json(200, summary);
      }

      if (action === "ai-interview") {
        assertCanEditHandover(caller.userId, existing);
        return json(
          200,
          await deps.ai.conductExitInterview(
            existing,
            req.body ?? {},
            workspaceMeta.domain
          )
        );
      }

      if (action === "attachments") {
        assertCanEditHandover(caller.userId, existing);
        const input = (req.body ?? {}) as CreateAttachmentInput;
        if (
          input.content_base64 &&
          ["text/plain", "text/markdown", "text/csv", "application/json"].includes(
            String(input.content_type || "").toLowerCase()
          )
        ) {
          const decoded = Buffer.from(input.content_base64, "base64").toString("utf8");
          const secretHits = detectBlockedSecrets([decoded]);
          if (secretHits.length > 0) {
            throw new HttpError(
              400,
              "SECRET_DETECTED",
              `Blocked secret content in attachment (${secretHits.join(", ")}).`
            );
          }
        }
        const created = await deps.attachments.createPendingUpload({
          handoverId,
          uploadedBy: caller.userId,
          input,
        });
        return json(201, created);
      }
    }

    // Attachment Commit & Download
    const commitMatch = normalizedPath.match(
      /^\/handovers\/([^/]+)\/attachments\/([^/]+)\/commit$/
    );
    if (commitMatch && method === "POST") {
      const handoverId = decodeURIComponent(commitMatch[1]);
      const attachmentId = decodeURIComponent(commitMatch[2]);
      const existing = await deps.store.getHandoverById(handoverId);
      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Handover not found.");
      }
      assertCanEditHandover(caller.userId, existing);
      const committed = await deps.attachments.verifyAndCommitUpload({
        handoverId,
        attachmentId,
        actorUserId: caller.userId,
      });
      return json(200, { attachment: committed });
    }

    const attGetMatch = normalizedPath.match(
      /^\/handovers\/([^/]+)\/attachments\/([^/]+)(?:\/(content))?$/
    );
    if (attGetMatch && method === "GET") {
      const handoverId = decodeURIComponent(attGetMatch[1]);
      const attachmentId = decodeURIComponent(attGetMatch[2]);
      const isContent = attGetMatch[3] === "content";

      const handover = await deps.store.getHandoverById(handoverId);
      if (!handover) {
        throw new HttpError(404, "NOT_FOUND", "Handover not found.");
      }
      assertCanReadHandover(caller.userId, handover, memberProfile.designation);
      const attachment = await deps.store.getAttachmentById(
        handoverId,
        attachmentId
      );
      if (!attachment) {
        throw new HttpError(404, "NOT_FOUND", "Attachment not found.");
      }
      if (!isContent) {
        return json(200, await deps.attachments.getDownloadInfo(attachment));
      }
      if (attachment.status !== "Committed") {
        throw new HttpError(409, "ATTACHMENT_NOT_COMMITTED", "Not committed.");
      }
      const mem = deps.store as MemoryDataStore;
      const buf =
        mem.localAttachmentBytes?.get(attachment.s3_object_key) ??
        Buffer.from(`Fictional attachment: ${attachment.file_name}\n`, "utf8");
      const safeFileName = attachment.file_name.replace(/["\r\n]/g, "_");
      return {
        statusCode: 200,
        headers: {
          "content-type": attachment.content_type,
          "content-disposition": `attachment; filename="${safeFileName}"`,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store",
        },
        body: null,
        rawBuffer: buf,
      };
    }

    return json(404, {
      error: "NOT_FOUND",
      message: "Requested API route was not found.",
    });
  };

  try {
    return finalize(await routeRequest());
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return finalize(
        json(err.statusCode, {
          error: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        })
      );
    }
    emitStructuredLog("error", "api_unhandled_error", {
      requestId,
      method,
      path: normalizedPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return finalize(
      json(500, {
        error: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      })
    );
  }
}
