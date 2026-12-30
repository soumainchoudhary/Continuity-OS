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
  WorkspaceDomain,
  WorkspaceMetadata,
  WorkspacePresetId,
} from "../types/domain";

export interface SuccessionSnapshot {
  organisationId: string;
  organisationName: string;
  domain: WorkspaceDomain;
  departments: Department[];
  members: SuccessionMember[];
  requirements: KnowledgeRequirement[];
  processes: OperationalProcess[];
  handovers: Handover[];
}

export interface ContinuityDataStore {
  authorizeMember(user: AuthenticatedUser): Promise<SuccessionMember>;
  getWorkspaceMeta(): Promise<WorkspaceMetadata>;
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
  listHandoversByStatus(status: HandoverStatus): Promise<Handover[]>;
  putHandover(handover: Handover): Promise<void>;
  updateHandoverRecord(
    handoverId: string,
    updates: Partial<Handover>,
    expectedUpdatedAt: string
  ): Promise<Handover>;
  deleteHandover(handoverId: string): Promise<void>;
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
  upsertDepartment(department: Department): Promise<Department>;
  upsertMember(member: SuccessionMember): Promise<SuccessionMember>;
  upsertRequirement(req: KnowledgeRequirement): Promise<KnowledgeRequirement>;
  upsertProcess(proc: OperationalProcess): Promise<OperationalProcess>;
  deleteDepartment(departmentId: string): Promise<void>;
  deleteMember(memberId: string): Promise<void>;
  deleteRequirement(requirementId: string): Promise<void>;
  deleteProcess(processId: string): Promise<void>;
  switchLocalPreset?(
    presetId: WorkspacePresetId
  ): Promise<{ snapshot: SuccessionSnapshot; defaultMember: SuccessionMember }>;
}
