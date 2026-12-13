# ContinuityOS — Master Product Vision & Technical Blueprint

- **Competition:** AWS CodeQuest 2026 — Track 7: Handover Vault
- **Tagline:** People graduate. Knowledge shouldn't.

## Three Competitive Differentiators
1. **Knowledge Debt Engine:** Deterministic weighted readiness (`Readiness = Sum(acknowledged weights) / Sum(all weights) × 100`, `Knowledge Debt = 100 − Readiness`). Risk levels: Critical (`< 40%`), High (`40% to < 60%`), Moderate (`60% to < 80%`), Ready (`>= 80%`), `not_configured` when empty or zero weights. Critical missing requirements surface independently of aggregate scores.
2. **Graduation Impact Simulator:** Deterministic scenario evaluation across departing leaders, operational processes, required knowledge, and assigned successors. Acknowledged knowledge survives departures; unassigned roles, untransferred dependencies, unacknowledged transfers, and missing mandatory items are flagged with corrective handover links.
3. **AI Exit Interview:** Structured Bedrock-assisted capture producing summary, structured knowledge suggestions, and targeted follow-up questions. Output remains unapproved until reviewed and saved by an authorised editor; manual fallback is always available.

## Closed Operational Loop
`Detect -> Capture -> Review -> Transfer -> Acknowledge -> Measure -> Simulate -> Improve`
