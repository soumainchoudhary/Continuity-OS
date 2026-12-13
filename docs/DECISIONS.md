# ContinuityOS — Architectural Decisions

1. **Unified Status Model:** Handovers use `"Draft" | "Shared" | "Acknowledged" | "Archived"`, and Knowledge Requirements derive `"Missing" | HandoverStatus` directly from linked handovers (`req.handover_id` or `handover.requirement_ids`).
2. **Draft-Only Editing & Single Designated Successor:** Once a handover moves to `Shared`, `Acknowledged`, or `Archived`, content cannot be silently mutated; each handover designates one primary successor.
3. **Verified Attachment Commits:** Attachments start as `PendingUpload` and transition to `Committed` only after upload verification (`HeadObject` in S3).
4. **Strict Cognito Subject Mapping:** Production endpoints authenticate Cognito tokens and match `claims.sub` against `SuccessionMember.cognito_sub` without trusting unverified email claims.
5. **Explicit Seeding & Mode Isolation:** Production DynamoDB mode never silently falls back to fictional fixtures; local demo mode is explicitly badged and isolated to `APP_MODE=local`.
