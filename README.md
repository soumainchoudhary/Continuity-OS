# ContinuityOS

> **People graduate. Knowledge shouldn't.**
>
> Institutional Memory and Succession Intelligence Platform — AWS CodeQuest 2026 (Track 7: Handover Vault)

ContinuityOS transforms student-society handovers from passive file storage into measurable succession readiness through three integrated capabilities:

1. **Knowledge Debt Engine:** Deterministic weighted readiness scoring (`Readiness = Sum(acknowledged requirement weights) / Sum(all required weights) × 100`, `Knowledge Debt = 100 − Readiness`) linked directly to actual handover acknowledgements via `requirement_ids`.
2. **Graduation Impact Simulator:** Deterministic, non-mutating scenario analysis over operational processes, departing leads, required knowledge dependencies, and assigned successors.
3. **AI Exit Interview:** Amazon Bedrock–assisted structured interview extracting operational knowledge suggestions and targeted follow-up questions, enforcing human review before saving and manual fallback when AI is unavailable.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, custom responsive design system (`frontend/`)
- **Backend:** Node.js 22, TypeScript, AWS Lambda, AWS SDK for JavaScript v3 (`backend/`)
- **Infrastructure:** AWS SAM (`infra/template.yaml`)

## AWS Services & Responsibilities

| AWS Service | Responsibility |
|---|---|
| **AWS Amplify Hosting** | Hosts the production React/Vite frontend |
| **Amazon Cognito** | User Pool SRP authentication and JWT issuance (`aws.cognito.signin.user.admin` scope + `sub` mapping) |
| **Amazon API Gateway (HTTP API)** | Authenticated HTTPS routing, throttling, CORS, and Cognito JWT validation |
| **AWS Lambda** | Stateless business logic, deterministic Knowledge Debt & Simulation engines, RBAC enforcement |
| **Amazon DynamoDB** | Persistent storage (`HandoversTable`, `AttachmentsTable`, `ActivityTable`, `SuccessionTable`) |
| **Amazon S3** | Private supporting attachments bucket with TLS-only policy, CORS, and 5-minute presigned URLs |
| **Amazon Bedrock** | Server-side structured exit interview extraction, follow-up questions, and handover summaries |

## System Architecture

```mermaid
flowchart LR
  User["Browser (React + Vite / Amplify)"] -->|Cognito SRP JWT| Cognito["Amazon Cognito User Pool"]
  User -->|Bearer JWT over HTTPS| APIGW["Amazon API Gateway (HTTP API)"]
  APIGW -->|Validated JWT Claims| Lambda["AWS Lambda (Node.js 22 / TypeScript)"]
  Lambda -->|CRUD + Queries| DDB["Amazon DynamoDB (Handovers, Attachments, Activity, Succession)"]
  Lambda -->|Presigned PUT / HeadObject / GET| S3["Amazon S3 (Private Bucket)"]
  Lambda -->|InvokeModel / Converse| Bedrock["Amazon Bedrock"]
```

---

## Local Setup & Development

1. **Install dependencies:**
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. **Run automated tests & builds:**
   ```bash
   npm --prefix backend test
   npm --prefix backend run build
   npm --prefix frontend run build
   ```
3. **Start local development servers** (`APP_MODE=local` with fictional *Aster Robotics Society* dataset and explicit mock AI banner):
   ```bash
   # Terminal 1 — Backend API (http://localhost:4000)
   npm --prefix backend run dev

   # Terminal 2 — Frontend Vite App (http://localhost:5173)
   npm --prefix frontend run dev
   ```

## Fictional Demo Accounts (Local Mode)
- **Lina Sen** (`aster-lina`) — Outgoing Leader & Sponsorship Lead
- **Kai Rao** (`aster-kai`) — Incoming Successor
- **Noor Vale** (`aster-noor`) — Technical Coordinator

## AWS Deployment & Idempotent Seeding

1. Build backend and deploy SAM stack:
   ```bash
   npm --prefix backend run build
   sam build -t infra/template.yaml
   sam deploy --guided
   ```
2. Create Cognito demo users in the deployed `UserPool`, obtain their `sub` UUIDs and CloudFormation stack outputs, and run the idempotent seeder:
   ```powershell
   $env:AWS_REGION="<deployed-region>"
   $env:SUCCESSION_TABLE="<stack-output-SuccessionTableName>"
   $env:HANDOVERS_TABLE="<stack-output-HandoversTableName>"
   $env:COGNITO_SUB_LINA="<cognito-sub-for-lina>"
   $env:COGNITO_SUB_KAI="<cognito-sub-for-kai>"
   $env:COGNITO_SUB_NOOR="<cognito-sub-for-noor>"
   $env:SEED_SAMPLE_HANDOVERS="true"
   node backend/dist/succession/seedCli.js
   ```

## Documentation
- [SPEC.md](SPEC.md) — Technical specification
- [AGENTS.md](AGENTS.md) — AI coding instructions
- [docs/MASTER_BLUEPRINT.md](docs/MASTER_BLUEPRINT.md) — Product vision & guardrails
- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) — Complete REST API contract
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architectural decisions

## Disclosure of AI Tools & Libraries
- Built with TypeScript, React, Vite, `aws-amplify`, `@aws-sdk/*` v3, and `aws-jwt-verify`.
- Assisted by AI coding tools during architecture specification, code implementation, and test verification.
