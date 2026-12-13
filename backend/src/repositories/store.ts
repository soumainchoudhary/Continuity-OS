import type {
  ActivityEvent,
  Attachment,
  AuthenticatedUser,
  Department,
  Handover,
  HandoverStatus,
  KnowledgeRequirement,
  OperationalProcess,
  SuccessionMember,
} from "../types/domain";

export interface SuccessionSnapshot {
  organisationId: string;
  organisationName: string;
  departments: Department[];
  members: SuccessionMember[];
  requirements: KnowledgeRequirement[];
  processes: OperationalProcess[];
  handovers: Handover[];
}

export interface ContinuityDataStore {
  authorizeMember(user: AuthenticatedUser): Promise<SuccessionMember>;
  listMembers(): Promise<SuccessionMember[]>;
  getHandoverById(handoverId: string): Promise<Handover | null>;
  listHandoversBySender(
    senderUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]>;
  listHandoversByRecipient(
    recipientUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]>;
  putHandover(handover: Handover): Promise<void>;
  updateHandoverRecord(
    handoverId: string,
    updates: Partial<Handover>,
    expectedUpdatedAt: string
  ): Promise<Handover>;
  putAttachmentRecord(attachment: Attachment): Promise<void>;
  getAttachmentById(
    handoverId: string,
    attachmentId: string
  ): Promise<Attachment | null>;
  listAttachmentsByHandover(handoverId: string): Promise<Attachment[]>;
  recordActivityEvent(
    event: Omit<ActivityEvent, "event_id" | "event_timestamp">
  ): Promise<ActivityEvent>;
  listActivityByHandover(handoverId: string): Promise<ActivityEvent[]>;
  loadSuccessionSnapshot(departmentId?: string): Promise<SuccessionSnapshot>;
}
