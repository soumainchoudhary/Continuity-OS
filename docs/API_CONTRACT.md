# ContinuityOS — Unified API Contract

All endpoints except `GET /health` and local-only `GET /auth/local-accounts` + `POST /auth/local-login` require `Authorization: Bearer <token>`.

## Error Envelope
`{ "error": string, "message": string, "details"?: ValidationError[] }`

## Endpoints

### System & Auth
- `GET /health` -> `{ status: "ok", mode: "local" | "aws", bedrockEnabled: boolean, timestamp: string }`
- `GET /auth/local-accounts` *(local mode only)* -> `{ accounts: SuccessionMember[], mode: "local" }`
- `POST /auth/local-login` *(local mode only)* -> `{ token: string, user: SuccessionMember, mode: "local" }`
- `GET /auth/me` -> `{ user: AuthenticatedMemberView, mode: "local" | "aws" }`

### Core Handover Lifecycle
- `GET /handovers?role=incoming|outgoing&status=...` -> `Handover[]`
- `POST /handovers` -> `201 Handover` (accepts optional `requirement_ids?: string[]`)
- `GET /handovers/{handoverId}` -> `{ handover: Handover, attachments: Attachment[], activity: ActivityEvent[] }`
- `PATCH /handovers/{handoverId}` -> `200 Handover` (Draft only; supports `expectedUpdatedAt` optimistic concurrency & `requirement_ids?: string[]`)
- `POST /handovers/{handoverId}/share` -> `200 Handover` (single designated successor; not self)
- `POST /handovers/{handoverId}/acknowledge` -> `200 Handover` (assigned successor only; idempotent)
- `POST /handovers/{handoverId}/archive` -> `200 Handover` (owner only)

### Verified S3 Attachments
- `POST /handovers/{handoverId}/attachments` -> `201 { attachment: Attachment (PendingUpload), upload_url: string }`
- `POST /handovers/{handoverId}/attachments/{attachmentId}/commit` -> `200 { attachment: Attachment (Committed) }` (verifies S3 object via `HeadObject` in AWS mode)
- `GET /handovers/{handoverId}/attachments/{attachmentId}` -> `200 { download_url: string, attachment: Attachment }` (Committed only)

### AI Summary & AI Exit Interview
- `POST /handovers/{handoverId}/ai-summary` -> `200 AiSummaryOutput`
- `POST /handovers/{handoverId}/ai-interview` -> `200 AiExitInterviewResponse` (`assertCanEditHandover` enforced; `503 AI_UNAVAILABLE` fallback to manual entry)

### Knowledge Debt & Graduation Impact Simulator
- `GET /readiness?departmentId=...` -> `200 ReadinessReport`
- `GET /requirements?departmentId=...` -> `200 { organisation_id, organisation_name, requirements: KnowledgeRequirementView[] }`
- `GET /simulator/context` -> `200 SimulatorContextResponse`
- `POST /simulator/run` -> `200 SimulationResult` (`{ departing_member_ids: string[], department_id?: string }`)
