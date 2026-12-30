export type AppMode = "local" | "aws";

export type WorkspaceDomain =
  | "engineering"
  | "agency"
  | "compliance"
  | "society";

export type WorkspacePresetId =
  | "devops-bus-factor"
  | "msp-client-transitions"
  | "plant-lab-compliance"
  | "aster-society";

export type HandoverStatus = "Draft" | "Shared" | "Acknowledged" | "Archived";
export type HandoverPriority = "Low" | "Medium" | "High" | "Critical";
export type RequirementLifecycleStatus =
  | "Missing"
  | HandoverStatus
  | "Stale"
  | "Pending Approval";

export type RiskLevel =
  | "critical"
  | "high"
  | "moderate"
  | "ready"
  | "not_configured";

export interface PendingTask {
  id: string;
  title: string;
  description: string;
  status: "Pending" | "In Progress" | "Blocked" | "Done";
  due_date: string | null;
  owner?: string | null;
}

export interface ReferenceLink {
  label: string;
  url: string;
}

export interface Handover {
  handover_id: string;
  organisation_id?: string;
  title: string;
  description: string;
  category?: string;
  priority?: HandoverPriority;
  sender_user_id: string;
  recipient_user_ids: string[];
  status: HandoverStatus;
  context: string;
  completed_work: string[];
  pending_tasks: PendingTask[];
  blockers: string[];
  decisions: string[];
  references: ReferenceLink[];
  /** Explicit linkage to Knowledge Requirements updated on acknowledgement. */
  requirement_ids?: string[];
  review_comment?: string | null;
  coordinator_approved_at?: string | null;
  coordinator_approved_by?: string | null;
  ai_summary?: AiSummaryOutput | null;
  ai_summary_updated_at?: string | null;
  created_at: string;
  updated_at: string;
  shared_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by?: string | null;
}

export interface Attachment {
  attachment_id: string;
  handover_id: string;
  s3_object_key: string;
  s3_version_id?: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  uploaded_by: string;
  uploaded_at: string;
  status: "PendingUpload" | "Committed";
}

export type ActivityEventType =
  | "created"
  | "updated"
  | "shared"
  | "changes_requested"
  | "acknowledged"
  | "coordinator_approved"
  | "archived"
  | "attachment_added";

export interface ActivityEvent {
  event_id: string;
  handover_id: string;
  actor_user_id: string;
  event_type: ActivityEventType;
  event_timestamp: string;
  minimal_event_metadata?: Record<string, string | number | boolean>;
}

export interface AiPendingTaskSuggestion {
  title: string;
  description: string;
  due_date: string | null;
  confidence?: number;
}

export interface AiSummaryOutput {
  summary: string;
  completed_work: string[];
  pending_tasks: AiPendingTaskSuggestion[];
  blockers: string[];
  decisions: string[];
  open_questions: string[];
  missing_information: string[];
}

export interface InterviewRequirement {
  requirement_id: string;
  label: string;
  importance?: "Required" | "Recommended";
  criticality?: "Low" | "Medium" | "High" | "Critical";
}

export interface InterviewTurn {
  question: string;
  answer: string;
}

export interface AiExitInterviewRequest {
  category: string;
  requirements: InterviewRequirement[];
  currentAnswer: string;
  history: InterviewTurn[];
  finishRequested?: boolean;
}

export interface AiKnowledgeItemSuggestion {
  title: string;
  requirement_id: string | null;
  content: string;
  source_turn_index: number;
}

export interface AiMissingRequirement {
  requirement_id: string;
  reason: string;
  suggested_follow_up: string | null;
}

export interface AiExitInterviewResponse {
  status: "continue" | "ready_for_review";
  nextQuestion: string | null;
  summary: string;
  knowledgeItems: AiKnowledgeItemSuggestion[];
  missingRequirements: AiMissingRequirement[];
  warnings: string[];
  source?: "bedrock" | "local_mock";
  modelId?: string;
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface CreateOrUpdateHandoverInput {
  title?: string;
  description?: string;
  category?: string;
  priority?: HandoverPriority;
  recipient_user_ids?: string[];
  context?: string;
  completed_work?: string[];
  pending_tasks?: PendingTask[];
  blockers?: string[];
  decisions?: string[];
  references?: ReferenceLink[];
  requirement_ids?: string[];
  expectedUpdatedAt?: string;
}

export interface CreateAttachmentInput {
  file_name: string;
  content_type: string;
  size_bytes: number;
  content_base64?: string;
}

export interface HandoverDetailResponse {
  handover: Handover;
  attachments: Attachment[];
  activity: ActivityEvent[];
}

export interface Department {
  department_id: string;
  name: string;
  description: string;
}

export interface SuccessionMember {
  member_id: string;
  organisation_id: string;
  name: string;
  email: string;
  role_title: string;
  designation: "outgoing" | "incoming" | "coordinator";
  department_id: string;
  cognito_sub: string | null;
}

export interface KnowledgeRequirement {
  requirement_id: string;
  department_id: string;
  title: string;
  description: string;
  weight: number;
  critical: boolean;
  handover_id: string | null;
  /** Optional compliance/freshness SLA in days before verification becomes Stale. */
  review_interval_days?: number | null;
  /** Optional second-line coordinator sign-off gate before counting toward readiness. */
  requires_coordinator_approval?: boolean;
}

export interface KnowledgeRequirementView extends KnowledgeRequirement {
  department_name: string;
  status: RequirementLifecycleStatus;
  acknowledged: boolean;
  resolved_handover_id: string | null;
  last_acknowledged_at?: string | null;
  expires_at?: string | null;
  is_stale?: boolean;
  awaiting_coordinator_approval?: boolean;
}

export interface DepartmentReadiness {
  department_id: string;
  department_name: string;
  configured: boolean;
  total_weight: number;
  acknowledged_weight: number;
  readiness_score: number | null;
  knowledge_debt: number | null;
  risk_level: RiskLevel;
  requirement_count: number;
  acknowledged_count: number;
  missing_critical_count: number;
}

export interface RecommendedAction {
  action_id: string;
  priority: "critical" | "high" | "moderate";
  title: string;
  description: string;
  department_id: string;
  requirement_id?: string;
  handover_id?: string | null;
}

export interface ReadinessReport {
  organisation_id: string;
  organisation_name: string;
  configured: boolean;
  overall_readiness: number | null;
  knowledge_debt: number | null;
  risk_level: RiskLevel;
  total_weight: number;
  acknowledged_weight: number;
  formula: string;
  departments: DepartmentReadiness[];
  missing_critical_requirements: KnowledgeRequirementView[];
  recommended_next_actions: RecommendedAction[];
  calculated_at: string;
}

export interface OperationalProcess {
  process_id: string;
  name: string;
  description: string;
  department_id: string;
  responsible_member_id: string;
  assigned_successor_id: string | null;
  required_requirement_ids: string[];
}

export type SimulationRiskReasonCode =
  | "role_unassigned"
  | "backup_departing"
  | "sole_owner_untransferred"
  | "unacknowledged_transfer"
  | "expired_verification"
  | "missing_mandatory_requirement";

export interface SimulationReason {
  code: SimulationRiskReasonCode;
  explanation: string;
  requirement_id?: string;
  handover_id?: string | null;
}

export interface AffectedProcessResult {
  process_id: string;
  process_name: string;
  department_id: string;
  department_name: string;
  responsible_member_id: string;
  responsible_member_name: string;
  assigned_successor_id: string | null;
  assigned_successor_name: string | null;
  at_risk: boolean;
  severity: "critical" | "high" | "safe";
  reasons: SimulationReason[];
  recommended_tasks: Array<{
    title: string;
    requirement_id?: string;
    handover_id?: string | null;
  }>;
}

export interface SimulationRequest {
  departing_member_ids: string[];
  department_id?: string;
}

export interface SimulationResult {
  scope_department_id: string | null;
  departing_member_ids: string[];
  current_operational_readiness: number;
  projected_operational_readiness: number;
  current_knowledge_readiness: number | null;
  projected_knowledge_readiness: number | null;
  survived_acknowledged_count: number;
  affected_processes: AffectedProcessResult[];
  missing_knowledge_dependencies: KnowledgeRequirementView[];
  unassigned_responsibilities: Array<{
    process_id: string;
    process_name: string;
    departing_member_name: string;
  }>;
  unacknowledged_transfers: Array<{
    requirement_id: string;
    title: string;
    handover_id: string | null;
  }>;
  recommended_corrective_actions: RecommendedAction[];
}

export interface SimulatorContextResponse {
  organisation_id: string;
  organisation_name: string;
  domain: WorkspaceDomain;
  departments: Department[];
  members: SuccessionMember[];
  processes: OperationalProcess[];
}

export interface WorkspaceMetadata {
  organisation_id: string;
  organisation_name: string;
  domain: WorkspaceDomain;
}

export interface AuditReport {
  generated_at: string;
  organisation_id: string;
  organisation_name: string;
  domain: WorkspaceDomain;
  overall_readiness: number | null;
  knowledge_debt: number | null;
  risk_level: RiskLevel;
  requirements: Array<{
    requirement_id: string;
    title: string;
    department_name: string;
    weight: number;
    critical: boolean;
    review_interval_days: number | null;
    status: RequirementLifecycleStatus;
    last_acknowledged_at: string | null;
    expires_at: string | null;
    is_stale: boolean;
    resolved_handover_id: string | null;
  }>;
  handovers: Array<{
    handover_id: string;
    title: string;
    status: HandoverStatus;
    sender_name: string;
    recipient_names: string[];
    requirement_ids: string[];
    shared_at: string | null;
    acknowledged_at: string | null;
    acknowledged_by: string | null;
    coordinator_approved_at: string | null;
    coordinator_approved_by: string | null;
    committed_attachments: number;
  }>;
  activity_events: ActivityEvent[];
}

export interface AuthenticatedUser {
  userId: string;
  organisationId?: string;
  email?: string;
  displayName?: string;
}

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: ValidationError[]
  ) {
    super(message);
    this.name = "HttpError";
  }
}
