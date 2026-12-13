# ContinuityOS — Technical Specification

## Core Architecture
- **Frontend:** React 19 + TypeScript + Vite (`frontend/`)
- **Backend:** Node.js 22 + TypeScript + AWS Lambda + AWS SDK v3 (`backend/`)
- **Infrastructure:** AWS SAM (`infra/template.yaml`)

## Lifecycle & Linkage
- Handover statuses: `"Draft" | "Shared" | "Acknowledged" | "Archived"`
- Requirement statuses: `"Missing" | "Draft" | "Shared" | "Acknowledged" | "Archived"`
- Handovers support optional `requirement_ids?: string[]` persisted across create, update, share, retrieve, and acknowledge operations.
- Only handovers in `Acknowledged` status (or `Archived` after a recorded `acknowledged_at` timestamp) count toward Knowledge Debt readiness.

## Security & Mode Separation
- `APP_MODE=local`: Explicit local demonstration mode with fictional *Aster Robotics Society* dataset, HMAC-signed local session tokens, in-memory attachment previews, and clearly labeled local mock AI extraction.
- `APP_MODE=aws`: Enforces Amazon Cognito JWT verification (`aws-jwt-verify`), strict `cognito_sub` member mapping (`403 FORBIDDEN` for unmapped users), DynamoDB persistence with optimistic concurrency (`expectedUpdatedAt`), verified S3 attachment commits (`PendingUpload` -> `HeadObject` -> `Committed`), and Amazon Bedrock calls. Production mode never falls back to mock authentication or fictional runtime fixtures.
