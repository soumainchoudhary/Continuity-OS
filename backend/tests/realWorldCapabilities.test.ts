import assert from "node:assert/strict";
import test from "node:test";
import { runGraduationSimulation } from "../src/domain/graduationSimulator";
import { calculateReadinessReport } from "../src/domain/knowledgeDebt";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import { buildWorkspacePreset } from "../src/repositories/presets";

async function loginAs(
  deps: ReturnType<typeof createApiDependencies>,
  memberId: string
): Promise<string> {
  const res = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId },
    },
    deps
  );
  assert.equal(res.statusCode, 200);
  return (res.body as { token: string }).token;
}

test("Compliance SLA expiry: Stale verification excludes requirement from readiness and triggers simulator expired_verification", () => {
  const preset = buildWorkspacePreset("plant-lab-compliance");
  const report = calculateReadinessReport({
    organisationId: preset.organisation_id,
    organisationName: preset.organisation_name,
    departments: preset.departments,
    requirements: preset.requirements,
    handovers: preset.handovers,
  });

  // HEPA requirement (35 pts, 30d interval) was acknowledged 45d ago -> Stale (excluded)
  // LOTO requirement (40 pts, 60d interval) was acknowledged 7d ago -> Fresh Acknowledged (40/100)
  assert.equal(report.acknowledged_weight, 40);
  assert.equal(report.overall_readiness, 40);
  assert.ok(
    report.missing_critical_requirements.some(
      (r) => r.requirement_id === "req-lab-hepa" && r.status === "Stale" && r.is_stale
    )
  );

  const sim = runGraduationSimulation({
    organisationId: preset.organisation_id,
    organisationName: preset.organisation_name,
    departments: preset.departments,
    members: preset.members,
    requirements: preset.requirements,
    processes: preset.processes,
    handovers: preset.handovers,
    departingMemberIds: ["lab-aris"],
  });

  const shiftProc = sim.affected_processes.find(
    (p) => p.process_id === "proc-lab-shift"
  );
  assert.ok(shiftProc);
  assert.equal(shiftProc.at_risk, true);
  assert.ok(
    shiftProc.reasons.some((r) => r.code === "expired_verification"),
    "Expected expired_verification reason for stale HEPA sign-off"
  );
});

test("Real-world Admin RBAC + Audit Export: coordinator creates department, requirement, process and exports audit trail; non-coordinator is 403", async () => {
  const store = new MemoryDataStore({ presetId: "devops-bus-factor" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const outgoingToken = await loginAs(deps, "eng-maya");
  const coordinatorToken = await loginAs(deps, "eng-priya");

  const forbiddenRes = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/departments",
      query: {},
      headers: { authorization: `Bearer ${outgoingToken}` },
      body: { name: "Unauthorized Team" },
    },
    deps
  );
  assert.equal(forbiddenRes.statusCode, 403);

  const deptRes = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/departments",
      query: {},
      headers: { authorization: `Bearer ${coordinatorToken}` },
      body: {
        department_id: "data-platform",
        name: "Data Platform",
        description: "Warehouse ETL and Airflow scheduling",
      },
    },
    deps
  );
  assert.equal(deptRes.statusCode, 200);

  const reqRes = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/requirements",
      query: {},
      headers: { authorization: `Bearer ${coordinatorToken}` },
      body: {
        requirement_id: "req-eng-etl",
        department_id: "data-platform",
        title: "Airflow Backfill Runbook",
        weight: 25,
        critical: true,
        review_interval_days: 60,
      },
    },
    deps
  );
  assert.equal(reqRes.statusCode, 200);

  const auditRes = await handleApiRequest(
    {
      method: "GET",
      path: "/audit-export",
      query: {},
      headers: { authorization: `Bearer ${coordinatorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(auditRes.statusCode, 200);
  const audit = auditRes.body as {
    domain: string;
    requirements: Array<{ requirement_id: string; status: string }>;
    handovers: Array<{ handover_id: string }>;
  };
  assert.equal(audit.domain, "engineering");
  assert.ok(audit.requirements.some((r) => r.requirement_id === "req-eng-etl"));
  assert.ok(
    audit.requirements.some(
      (r) => r.requirement_id === "req-eng-tls-rotation" && r.status === "Stale"
    )
  );
  assert.ok(audit.handovers.length >= 3);
});

test("AWS mode blocks local preset enumeration and switching", async () => {
  const store = new MemoryDataStore({ presetId: "msp-client-transitions" });
  const deps = createApiDependencies({
    mode: "aws",
    bedrockEnabled: false,
    store,
  });

  const listRes = await handleApiRequest(
    {
      method: "GET",
      path: "/auth/local-presets",
      query: {},
      headers: {},
      body: undefined,
    },
    deps
  );
  assert.equal(listRes.statusCode, 403);

  const switchRes = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-preset",
      query: {},
      headers: {},
      body: { presetId: "devops-bus-factor" },
    },
    deps
  );
  assert.equal(switchRes.statusCode, 403);
});

test("Cross-tenant isolation: token from one workspace cannot read or switch into another service", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const asterLinaToken = await loginAs(deps, "aster-lina");

  // Authenticated session must not switch users or workspace presets directly
  const userSwitchAttempt = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: { authorization: `Bearer ${asterLinaToken}` },
      body: { memberId: "aster-kai" },
    },
    deps
  );
  assert.equal(userSwitchAttempt.statusCode, 403);

  const switchAttempt = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-preset",
      query: {},
      headers: { authorization: `Bearer ${asterLinaToken}` },
      body: { presetId: "devops-bus-factor" },
    },
    deps
  );
  assert.equal(switchAttempt.statusCode, 403);

  // Even if target store swaps tenant while unauthenticated, old Aster token is rejected (403)
  await store.switchLocalPreset("devops-bus-factor");
  const crossTenantRead = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: {},
      headers: { authorization: `Bearer ${asterLinaToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(crossTenantRead.statusCode, 401);
});
