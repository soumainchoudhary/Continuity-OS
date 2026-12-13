import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateReadinessReport,
  classifyRiskLevel,
} from "../src/domain/knowledgeDebt";
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  SEED_DEPARTMENTS,
  SEED_HANDOVERS,
  SEED_REQUIREMENTS,
} from "../src/repositories/fixtures";

test("Knowledge Debt: classifies risk threshold boundaries deterministically", () => {
  assert.equal(classifyRiskLevel(null), "not_configured");
  assert.equal(classifyRiskLevel(0), "critical");
  assert.equal(classifyRiskLevel(39.99), "critical");
  assert.equal(classifyRiskLevel(40), "high");
  assert.equal(classifyRiskLevel(59.99), "high");
  assert.equal(classifyRiskLevel(60), "moderate");
  assert.equal(classifyRiskLevel(79.99), "moderate");
  assert.equal(classifyRiskLevel(80), "ready");
  assert.equal(classifyRiskLevel(100), "ready");
});

test("Knowledge Debt: zero completion vs full completion", () => {
  const zero = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    requirements: SEED_REQUIREMENTS.map((r) => ({ ...r, handover_id: null })),
    handovers: [],
  });
  assert.equal(zero.overall_readiness, 0);
  assert.equal(zero.knowledge_debt, 100);
  assert.equal(zero.risk_level, "critical");

  const fullHandovers = SEED_REQUIREMENTS.map((r) => ({
    ...SEED_HANDOVERS[4],
    handover_id: `ack-${r.requirement_id}`,
    status: "Acknowledged" as const,
    requirement_ids: [r.requirement_id],
  }));
  const full = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    requirements: SEED_REQUIREMENTS,
    handovers: fullHandovers,
  });
  assert.equal(full.overall_readiness, 100);
  assert.equal(full.knowledge_debt, 0);
  assert.equal(full.missing_critical_requirements.length, 0);
});

test("Knowledge Debt: Draft & Shared handovers do not count; critical gaps surface at >=80%", () => {
  const baseline = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    requirements: SEED_REQUIREMENTS,
    handovers: SEED_HANDOVERS,
  });
  assert.equal(baseline.overall_readiness, 20);
  assert.equal(baseline.knowledge_debt, 80);

  const highWithGap = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: [SEED_DEPARTMENTS[0]],
    requirements: [
      { ...SEED_REQUIREMENTS[0], weight: 85, critical: false, handover_id: "h1" },
      { ...SEED_REQUIREMENTS[1], weight: 15, critical: true, handover_id: null },
    ],
    handovers: [{ ...SEED_HANDOVERS[4], handover_id: "h1", status: "Acknowledged" }],
  });
  assert.equal(highWithGap.overall_readiness, 85);
  assert.equal(highWithGap.risk_level, "ready");
  assert.equal(highWithGap.missing_critical_requirements.length, 1);
});

test("Knowledge Debt: duplicate requirements never inflate and invalid/empty weights return not_configured", () => {
  const dup = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: [SEED_DEPARTMENTS[0]],
    requirements: [SEED_REQUIREMENTS[0], { ...SEED_REQUIREMENTS[0] }],
    handovers: [
      {
        ...SEED_HANDOVERS[4],
        handover_id: SEED_REQUIREMENTS[0].handover_id!,
        status: "Acknowledged",
        requirement_ids: [SEED_REQUIREMENTS[0].requirement_id],
      },
      {
        ...SEED_HANDOVERS[4],
        handover_id: "extra-ho",
        status: "Acknowledged",
        requirement_ids: [SEED_REQUIREMENTS[0].requirement_id],
      },
    ],
  });
  assert.equal(dup.total_weight, 30);
  assert.equal(dup.acknowledged_weight, 30);
  assert.equal(dup.overall_readiness, 100);

  const empty = calculateReadinessReport({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: [
      { department_id: "marketing", name: "Marketing", description: "None" },
    ],
    requirements: [
      {
        requirement_id: "zero",
        department_id: "marketing",
        title: "Zero",
        description: "",
        weight: 0,
        critical: false,
        handover_id: null,
      },
    ],
    handovers: [],
  });
  assert.equal(empty.configured, false);
  assert.equal(empty.overall_readiness, null);
  assert.equal(empty.risk_level, "not_configured");
});
