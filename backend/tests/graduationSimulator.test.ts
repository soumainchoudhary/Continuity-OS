import assert from "node:assert/strict";
import test from "node:test";
import { runGraduationSimulation } from "../src/domain/graduationSimulator";
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  SEED_DEPARTMENTS,
  SEED_HANDOVERS,
  SEED_MEMBERS,
  SEED_PROCESSES,
  SEED_REQUIREMENTS,
} from "../src/repositories/fixtures";

test("Graduation Simulator: no departing members produces zero unassigned roles", () => {
  const res = runGraduationSimulation({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    members: SEED_MEMBERS,
    requirements: SEED_REQUIREMENTS,
    processes: SEED_PROCESSES,
    handovers: SEED_HANDOVERS,
    departingMemberIds: [],
  });
  assert.equal(res.unassigned_responsibilities.length, 0);
});

test("Graduation Simulator: single & multiple departures catch unassigned roles and departing successors", () => {
  const single = runGraduationSimulation({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    members: SEED_MEMBERS,
    requirements: SEED_REQUIREMENTS,
    processes: SEED_PROCESSES,
    handovers: SEED_HANDOVERS,
    departingMemberIds: ["aster-lina"],
  });
  assert.equal(single.survived_acknowledged_count, 2);
  assert.equal(single.unassigned_responsibilities.length, 1);

  const multi = runGraduationSimulation({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    members: SEED_MEMBERS,
    requirements: SEED_REQUIREMENTS,
    processes: SEED_PROCESSES,
    handovers: SEED_HANDOVERS,
    departingMemberIds: ["aster-noor", "aster-lina"],
  });
  const scoring = multi.affected_processes.find(
    (p) => p.process_id === "proc-scoring-display"
  );
  assert.ok(scoring?.reasons.some((r) => r.code === "role_unassigned"));
});

test("Graduation Simulator: full sponsorship transfer resolves risk deterministically without mutation", () => {
  const doneHandovers = SEED_REQUIREMENTS.filter(
    (r) => r.department_id === "sponsorship"
  ).map((r) => ({
    ...SEED_HANDOVERS[4],
    handover_id: `done-${r.requirement_id}`,
    status: "Acknowledged" as const,
    requirement_ids: [r.requirement_id],
  }));

  const snapBefore = JSON.stringify(doneHandovers);
  const s1 = runGraduationSimulation({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    members: SEED_MEMBERS,
    requirements: SEED_REQUIREMENTS,
    processes: SEED_PROCESSES,
    handovers: doneHandovers,
    departingMemberIds: ["aster-lina"],
    departmentId: "sponsorship",
  });
  const s2 = runGraduationSimulation({
    organisationId: ORGANISATION_ID,
    organisationName: ORGANISATION_NAME,
    departments: SEED_DEPARTMENTS,
    members: SEED_MEMBERS,
    requirements: SEED_REQUIREMENTS,
    processes: SEED_PROCESSES,
    handovers: doneHandovers,
    departingMemberIds: ["aster-lina"],
    departmentId: "sponsorship",
  });

  assert.deepEqual(s1, s2);
  assert.equal(JSON.stringify(doneHandovers), snapBefore);
  assert.equal(s1.projected_operational_readiness, 100);
  assert.equal(s1.affected_processes[0].at_risk, false);
});
