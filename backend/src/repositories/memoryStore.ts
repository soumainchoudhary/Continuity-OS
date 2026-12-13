import { randomUUID } from "node:crypto";
import {
  HttpError,
  type ActivityEvent,
  type Attachment,
  type AuthenticatedUser,
  type Handover,
  type HandoverStatus,
  type SuccessionMember,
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
import type { ContinuityDataStore, SuccessionSnapshot } from "./store";

export function matchProductionCognitoMember(
  members: SuccessionMember[],
  user: AuthenticatedUser
): SuccessionMember {
  const matched = members.find(
    (m) =>
      m.organisation_id === ORGANISATION_ID &&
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
  members: SuccessionMember[]
): Handover[] {
  const allowedIds = new Set<string>();
  for (const m of members) {
    if (m.organisation_id !== ORGANISATION_ID) continue;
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
  private readonly departments = structuredClone(SEED_DEPARTMENTS);
  private readonly members = structuredClone(SEED_MEMBERS);
  private readonly requirements = structuredClone(SEED_REQUIREMENTS);
  private readonly processes = structuredClone(SEED_PROCESSES);
  private readonly handovers: Handover[];
  private readonly attachments: Attachment[];
  private readonly activities: ActivityEvent[];
  public readonly localAttachmentBytes = new Map<string, Buffer>();

  constructor(seed?: {
    handovers?: Handover[];
    members?: SuccessionMember[];
    departments?: typeof SEED_DEPARTMENTS;
    requirements?: typeof SEED_REQUIREMENTS;
    processes?: typeof SEED_PROCESSES;
  }) {
    if (seed?.departments) this.departments = structuredClone(seed.departments);
    if (seed?.members) this.members = structuredClone(seed.members);
    if (seed?.requirements)
      this.requirements = structuredClone(seed.requirements);
    if (seed?.processes) this.processes = structuredClone(seed.processes);
    this.handovers = structuredClone(seed?.handovers ?? SEED_HANDOVERS);
    this.attachments = structuredClone(SEED_ATTACHMENTS);
    this.activities = structuredClone(SEED_ACTIVITIES);
  }

  async authorizeMember(user: AuthenticatedUser): Promise<SuccessionMember> {
    const bySub = this.members.find(
      (m) =>
        m.organisation_id === ORGANISATION_ID &&
        typeof m.cognito_sub === "string" &&
        m.cognito_sub.length > 0 &&
        m.cognito_sub === user.userId
    );
    if (bySub) return structuredClone(bySub);

    const byMemberId = this.members.find(
      (m) =>
        m.organisation_id === ORGANISATION_ID &&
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
      organisationId: ORGANISATION_ID,
      organisationName: ORGANISATION_NAME,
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
}
