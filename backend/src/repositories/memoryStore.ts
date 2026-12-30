import { randomUUID } from "node:crypto";
import {
  HttpError,
  type ActivityEvent,
  type Attachment,
  type AuthenticatedUser,
  type Department,
  type Handover,
  type HandoverStatus,
  type KnowledgeRequirement,
  type OperationalProcess,
  type SuccessionMember,
  type WorkspaceDomain,
  type WorkspaceMetadata,
  type WorkspacePresetId,
} from "../types/domain";
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  SEED_ACTIVITIES,
  SEED_ATTACHMENTS,
  SEED_DEPARTMENTS,
  SEED_HANDOVERS,
  SEED_MEMBERS,
  SEED_PROCESSES,
  SEED_REQUIREMENTS,
} from "./fixtures";
import { buildWorkspacePreset } from "./presets";
import type { ContinuityDataStore, SuccessionSnapshot } from "./store";

export function matchProductionCognitoMember(
  members: SuccessionMember[],
  user: AuthenticatedUser,
  organisationId: string = ORGANISATION_ID
): SuccessionMember {
  const matched = members.find(
    (m) =>
      m.organisation_id === organisationId &&
      typeof m.cognito_sub === "string" &&
      m.cognito_sub.length > 0 &&
      m.cognito_sub === user.userId
  );
  if (!matched) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Authenticated Cognito subject is not mapped to an authorised organisation member."
    );
  }
  return matched;
}

export function filterHandoversForOrganisation(
  handovers: Handover[],
  members: SuccessionMember[],
  organisationId: string = ORGANISATION_ID
): Handover[] {
  const allowedIds = new Set<string>();
  for (const m of members) {
    if (m.organisation_id !== organisationId) continue;
    allowedIds.add(m.member_id);
    if (typeof m.cognito_sub === "string" && m.cognito_sub.length > 0) {
      allowedIds.add(m.cognito_sub);
    }
  }
  return handovers.filter(
    (h) =>
      allowedIds.has(h.sender_user_id) ||
      (Array.isArray(h.recipient_user_ids) &&
        h.recipient_user_ids.some((id) => allowedIds.has(id)))
  );
}

export class MemoryDataStore implements ContinuityDataStore {
  private organisationId = ORGANISATION_ID;
  private organisationName = ORGANISATION_NAME;
  private domain: WorkspaceDomain = "society";
  private departments = structuredClone(SEED_DEPARTMENTS);
  private members = structuredClone(SEED_MEMBERS);
  private requirements = structuredClone(SEED_REQUIREMENTS);
  private processes = structuredClone(SEED_PROCESSES);
  private handovers: Handover[];
  private attachments: Attachment[];
  private activities: ActivityEvent[];
  public readonly localAttachmentBytes = new Map<string, Buffer>();

  constructor(seed?: {
    organisationId?: string;
    organisationName?: string;
    domain?: WorkspaceDomain;
    presetId?: WorkspacePresetId;
    handovers?: Handover[];
    members?: SuccessionMember[];
    departments?: typeof SEED_DEPARTMENTS;
    requirements?: typeof SEED_REQUIREMENTS;
    processes?: typeof SEED_PROCESSES;
  }) {
    if (seed?.presetId) {
      const preset = buildWorkspacePreset(seed.presetId);
      this.organisationId = preset.organisation_id;
      this.organisationName = preset.organisation_name;
      this.domain = preset.domain;
      this.departments = preset.departments;
      this.members = preset.members;
      this.requirements = preset.requirements;
      this.processes = preset.processes;
      this.handovers = preset.handovers;
      this.attachments = [];
      this.activities = preset.activities;
      return;
    }
    if (seed?.organisationId) this.organisationId = seed.organisationId;
    if (seed?.organisationName) this.organisationName = seed.organisationName;
    if (seed?.domain) this.domain = seed.domain;
    if (seed?.departments) this.departments = structuredClone(seed.departments);
    if (seed?.members) this.members = structuredClone(seed.members);
    if (seed?.requirements)
      this.requirements = structuredClone(seed.requirements);
    if (seed?.processes) this.processes = structuredClone(seed.processes);
    this.handovers = structuredClone(seed?.handovers ?? SEED_HANDOVERS);
    this.attachments = structuredClone(SEED_ATTACHMENTS);
    this.activities = structuredClone(SEED_ACTIVITIES);
  }

  async getWorkspaceMeta(): Promise<WorkspaceMetadata> {
    return {
      organisation_id: this.organisationId,
      organisation_name: this.organisationName,
      domain: this.domain,
    };
  }

  async authorizeMember(user: AuthenticatedUser): Promise<SuccessionMember> {
    if (user.organisationId && user.organisationId !== this.organisationId) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Token is not authorised for this service workspace."
      );
    }
    const bySub = this.members.find(
      (m) =>
        m.organisation_id === this.organisationId &&
        typeof m.cognito_sub === "string" &&
        m.cognito_sub.length > 0 &&
        m.cognito_sub === user.userId
    );
    if (bySub) return structuredClone(bySub);

    const byMemberId = this.members.find(
      (m) =>
        m.organisation_id === this.organisationId &&
        !m.cognito_sub &&
        m.member_id === user.userId
    );
    if (byMemberId) return structuredClone(byMemberId);

    throw new HttpError(
      403,
      "FORBIDDEN",
      "User is not an authorised organisation member."
    );
  }

  async listMembers(): Promise<SuccessionMember[]> {
    return structuredClone(this.members);
  }

  async getHandoverById(handoverId: string): Promise<Handover | null> {
    const found = this.handovers.find((h) => h.handover_id === handoverId);
    return found ? structuredClone(found) : null;
  }

  async listHandoversBySender(
    senderUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]> {
    return structuredClone(
      this.handovers
        .filter(
          (h) =>
            h.sender_user_id === senderUserId &&
            (!status || h.status === status)
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    );
  }

  async listHandoversByRecipient(
    recipientUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]> {
    return structuredClone(
      this.handovers
        .filter(
          (h) =>
            h.recipient_user_ids.includes(recipientUserId) &&
            h.status === (status ?? "Shared")
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    );
  }

  async listHandoversByStatus(status: HandoverStatus): Promise<Handover[]> {
    return structuredClone(
      this.handovers
        .filter((h) => h.status === status)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    );
  }

  async putHandover(handover: Handover): Promise<void> {
    const idx = this.handovers.findIndex(
      (h) => h.handover_id === handover.handover_id
    );
    if (idx >= 0) this.handovers[idx] = structuredClone(handover);
    else this.handovers.push(structuredClone(handover));
  }

  async updateHandoverRecord(
    handoverId: string,
    updates: Partial<Handover>,
    expectedUpdatedAt: string
  ): Promise<Handover> {
    const idx = this.handovers.findIndex((h) => h.handover_id === handoverId);
    if (idx < 0) {
      throw new HttpError(404, "NOT_FOUND", "Handover not found.");
    }
    const current = this.handovers[idx];
    if (current.updated_at !== expectedUpdatedAt) {
      throw new HttpError(
        409,
        "CONFLICT",
        "Handover was modified concurrently. Refresh and retry."
      );
    }
    const definedUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, value]) => value !== undefined)
    ) as Partial<Handover>;
    const next: Handover = {
      ...current,
      ...definedUpdates,
      handover_id: current.handover_id,
    };
    this.handovers[idx] = structuredClone(next);
    return structuredClone(next);
  }

  async deleteHandover(handoverId: string): Promise<void> {
    const idx = this.handovers.findIndex((h) => h.handover_id === handoverId);
    if (idx < 0) {
      throw new HttpError(404, "NOT_FOUND", "Handover not found.");
    }
    this.handovers.splice(idx, 1);
  }

  async putAttachmentRecord(attachment: Attachment): Promise<void> {
    const idx = this.attachments.findIndex(
      (a) =>
        a.handover_id === attachment.handover_id &&
        a.attachment_id === attachment.attachment_id
    );
    if (idx >= 0) this.attachments[idx] = structuredClone(attachment);
    else this.attachments.push(structuredClone(attachment));
  }

  async getAttachmentById(
    handoverId: string,
    attachmentId: string
  ): Promise<Attachment | null> {
    const found = this.attachments.find(
      (a) => a.handover_id === handoverId && a.attachment_id === attachmentId
    );
    return found ? structuredClone(found) : null;
  }

  async listAttachmentsByHandover(handoverId: string): Promise<Attachment[]> {
    return structuredClone(
      this.attachments.filter((a) => a.handover_id === handoverId)
    );
  }

  async recordActivityEvent(
    event: Omit<ActivityEvent, "event_id" | "event_timestamp">
  ): Promise<ActivityEvent> {
    const full: ActivityEvent = {
      ...event,
      event_id: `act-${randomUUID().slice(0, 8)}`,
      event_timestamp: new Date().toISOString(),
    };
    this.activities.push(structuredClone(full));
    return structuredClone(full);
  }

  async listActivityByHandover(handoverId: string): Promise<ActivityEvent[]> {
    return structuredClone(
      this.activities
        .filter((a) => a.handover_id === handoverId)
        .sort((a, b) => a.event_timestamp.localeCompare(b.event_timestamp))
    );
  }

  async loadSuccessionSnapshot(
    departmentId?: string
  ): Promise<SuccessionSnapshot> {
    return {
      organisationId: this.organisationId,
      organisationName: this.organisationName,
      domain: this.domain,
      departments: structuredClone(this.departments),
      members: structuredClone(this.members),
      requirements: structuredClone(
        departmentId
          ? this.requirements.filter((r) => r.department_id === departmentId)
          : this.requirements
      ),
      processes: structuredClone(
        departmentId
          ? this.processes.filter((p) => p.department_id === departmentId)
          : this.processes
      ),
      handovers: structuredClone(this.handovers),
    };
  }

  async upsertDepartment(dept: Department): Promise<Department> {
    const idx = this.departments.findIndex(
      (d) => d.department_id === dept.department_id
    );
    if (idx >= 0) this.departments[idx] = structuredClone(dept);
    else this.departments.push(structuredClone(dept));
    return structuredClone(dept);
  }

  async upsertMember(member: SuccessionMember): Promise<SuccessionMember> {
    const clean = { ...member, organisation_id: this.organisationId };
    const idx = this.members.findIndex((m) => m.member_id === clean.member_id);
    if (idx >= 0) this.members[idx] = structuredClone(clean);
    else this.members.push(structuredClone(clean));
    return structuredClone(clean);
  }

  async upsertRequirement(
    req: KnowledgeRequirement
  ): Promise<KnowledgeRequirement> {
    const idx = this.requirements.findIndex(
      (r) => r.requirement_id === req.requirement_id
    );
    if (idx >= 0) this.requirements[idx] = structuredClone(req);
    else this.requirements.push(structuredClone(req));
    return structuredClone(req);
  }

  async upsertProcess(proc: OperationalProcess): Promise<OperationalProcess> {
    const idx = this.processes.findIndex(
      (p) => p.process_id === proc.process_id
    );
    if (idx >= 0) this.processes[idx] = structuredClone(proc);
    else this.processes.push(structuredClone(proc));
    return structuredClone(proc);
  }

  async deleteDepartment(departmentId: string): Promise<void> {
    const idx = this.departments.findIndex(
      (d) => d.department_id === departmentId
    );
    if (idx < 0) throw new HttpError(404, "NOT_FOUND", "Department not found.");
    this.departments.splice(idx, 1);
  }

  async deleteMember(memberId: string): Promise<void> {
    const idx = this.members.findIndex((m) => m.member_id === memberId);
    if (idx < 0) throw new HttpError(404, "NOT_FOUND", "Member not found.");
    this.members.splice(idx, 1);
  }

  async deleteRequirement(requirementId: string): Promise<void> {
    const idx = this.requirements.findIndex(
      (r) => r.requirement_id === requirementId
    );
    if (idx < 0) throw new HttpError(404, "NOT_FOUND", "Requirement not found.");
    this.requirements.splice(idx, 1);
  }

  async deleteProcess(processId: string): Promise<void> {
    const idx = this.processes.findIndex((p) => p.process_id === processId);
    if (idx < 0) throw new HttpError(404, "NOT_FOUND", "Process not found.");
    this.processes.splice(idx, 1);
  }

  async switchLocalPreset(presetId: WorkspacePresetId): Promise<{
    snapshot: SuccessionSnapshot;
    defaultMember: SuccessionMember;
  }> {
    const preset = buildWorkspacePreset(presetId);
    this.organisationId = preset.organisation_id;
    this.organisationName = preset.organisation_name;
    this.domain = preset.domain;
    this.departments = preset.departments;
    this.members = preset.members;
    this.requirements = preset.requirements;
    this.processes = preset.processes;
    this.handovers.splice(0, this.handovers.length, ...preset.handovers);
    this.attachments.splice(0, this.attachments.length);
    this.activities.splice(0, this.activities.length, ...preset.activities);
    this.localAttachmentBytes.clear();
    return {
      snapshot: await this.loadSuccessionSnapshot(),
      defaultMember: structuredClone(this.members[0]),
    };
  }
}
