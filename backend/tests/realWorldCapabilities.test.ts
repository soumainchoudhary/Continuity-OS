import assert from "node:assert/strict";
import test from "node:test";
import { runGraduationSimulation } from "../src/domain/graduationSimulator";
import { calculateReadinessReport } from "../src/domain/knowledgeDebt";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import { buildWorkspacePreset } from "../src/repositories/presets";
import {
  BedrockAiService,
  type BedrockClientLike,
} from "../src/services/bedrockService";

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
  assert.ok(crossTenantRead.statusCode === 401 || crossTenantRead.statusCode === 403);
});

test("Simulator baseline math: zero departures produces zero continuity delta", () => {
  const preset = buildWorkspacePreset("devops-bus-factor");
  const sim = runGraduationSimulation({
    organisationId: preset.organisation_id,
    organisationName: preset.organisation_name,
    departments: preset.departments,
    members: preset.members,
    requirements: preset.requirements,
    processes: preset.processes,
    handovers: preset.handovers,
    departingMemberIds: [],
  });
  assert.equal(sim.current_operational_readiness, sim.projected_operational_readiness);
});

test("Request Changes returns Shared -> Draft and Coordinator approval gates Compliance SOPs", async () => {
  const store = new MemoryDataStore({ presetId: "plant-lab-compliance" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const arisToken = await loginAs(deps, "lab-aris");
  const jordanToken = await loginAs(deps, "lab-jordan");
  const hanaToken = await loginAs(deps, "lab-hana");

  const created = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: {
        title: "Solvent Spill Containment",
        context: "Shut off valve V-12 and trigger Bay 2 exhaust.",
        recipient_user_ids: ["lab-jordan"],
        requirement_ids: ["req-lab-spill"],
      },
    },
    deps
  );
  assert.equal(created.statusCode, 201);
  const hid = (created.body as { handover_id: string }).handover_id;

  const shared = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/share`,
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: { recipient_user_ids: ["lab-jordan"] },
    },
    deps
  );
  assert.equal(shared.statusCode, 200);

  // Jordan returns for changes
  const returned = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/request-changes`,
      query: {},
      headers: { authorization: `Bearer ${jordanToken}` },
      body: { comment: "Add waste manifest form number" },
    },
    deps
  );
  assert.equal(returned.statusCode, 200);
  assert.equal((returned.body as { status: string }).status, "Draft");
  assert.equal(
    (returned.body as { review_comment: string }).review_comment,
    "Add waste manifest form number"
  );

  // Aris updates and re-shares; Jordan acknowledges
  await handleApiRequest(
    {
      method: "PATCH",
      path: `/handovers/${hid}`,
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: { context: "Shut off valve V-12, trigger exhaust, log Form HM-4." },
    },
    deps
  );
  await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/share`,
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: { recipient_user_ids: ["lab-jordan"] },
    },
    deps
  );
  await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/acknowledge`,
      query: {},
      headers: { authorization: `Bearer ${jordanToken}` },
      body: {},
    },
    deps
  );

  // Requires coordinator approval before counting toward readiness (stays 40% until Hana approves)
  const preApprove = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal((preApprove.body as { overall_readiness: number }).overall_readiness, 40);

  const approveRes = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/approve`,
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(approveRes.statusCode, 200);

  const postApprove = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal((postApprove.body as { overall_readiness: number }).overall_readiness, 65);
});

test("Server blocks raw secrets in handovers and redacts all AI summary fields before Bedrock", async () => {
  const store = new MemoryDataStore({ presetId: "devops-bus-factor" });
  let capturedPrompt = "";
  const mockAi = new BedrockAiService(true, "m", 5000, {
    async send(cmd) {
      capturedPrompt = JSON.stringify(cmd.input.messages);
      return {
        output: {
          message: {
            content: [
              {
                text: JSON.stringify({
                  summary: "Safe summary",
                  completed_work: [],
                  pending_tasks: [],
                  blockers: [],
                  decisions: [],
                  open_questions: [],
                  missing_information: [],
                }),
              },
            ],
          },
        },
      };
    },
  } as unknown as BedrockClientLike);

  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: true,
    store,
    ai: mockAi,
  });
  const mayaToken = await loginAs(deps, "eng-maya");

  const blockedRes = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${mayaToken}` },
      body: {
        title: "DB Access",
        context: "Connect via postgres://admin:SuperSecret99@prod.db:5432/app",
      },
    },
    deps
  );
  assert.equal(blockedRes.statusCode, 400);

  // Even if legacy record had credentials in blockers/completed_work, AI summary redacts them
  const ho = (await store.getHandoverById("ho-eng-tf"))!;
  await store.updateHandoverRecord(
    ho.handover_id,
    { blockers: ["Using ghp_abcdefghijklmnopqrstuvwxyz123456 in CI"] },
    ho.updated_at
  );
  const sumRes = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/ai-summary`,
      query: {},
      headers: { authorization: `Bearer ${mayaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(sumRes.statusCode, 200);
  assert.doesNotMatch(capturedPrompt, /ghp_abcdefghijklmnopqrstuvwxyz123456/);
  assert.match(capturedPrompt, /\[REDACTED_SECRET\]/);
});

test("Segregation of duties, audit queue, Pending Approval badge, backup_departing simulator, and strict input/attachment validation", async () => {
  const store = new MemoryDataStore({ presetId: "plant-lab-compliance" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });
  const arisToken = await loginAs(deps, "lab-aris");
  const hanaToken = await loginAs(deps, "lab-hana");

  // Non-coordinator blocked from /handovers?role=audit
  const deniedAuditQueue = await handleApiRequest(
    {
      method: "GET",
      path: "/handovers",
      query: { role: "audit" },
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(deniedAuditQueue.statusCode, 403);

  // If Coordinator Hana is ALSO the recipient and acknowledges, Hana cannot self-approve (403)
  const hoCreate = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: {
        title: "Spill Handover",
        context: "Secondary containment steps.",
        recipient_user_ids: ["lab-hana"],
        requirement_ids: ["req-lab-spill"],
      },
    },
    deps
  );
  const hid = (hoCreate.body as { handover_id: string }).handover_id;
  await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/share`,
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: { recipient_user_ids: ["lab-hana"] },
    },
    deps
  );
  await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/acknowledge`,
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: {},
    },
    deps
  );

  // Requirement surfaces as "Pending Approval" before second-line coordinator approval
  const readinessPending = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: undefined,
    },
    deps
  );
  const pendingReq = (
    readinessPending.body as {
      missing_critical_requirements: Array<{ requirement_id: string; status: string }>;
    }
  ).missing_critical_requirements.find((r) => r.requirement_id === "req-lab-spill");
  assert.equal(pendingReq?.status, "Pending Approval");

  // Coordinator cannot grant approval on handover where they were the recipient
  const selfApproveBlocked = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${hid}/approve`,
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(selfApproveBlocked.statusCode, 403);

  // Coordinator audit queue lists acknowledged items
  const auditQueue = await handleApiRequest(
    {
      method: "GET",
      path: "/handovers",
      query: { role: "audit" },
      headers: { authorization: `Bearer ${hanaToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(auditQueue.statusCode, 200);
  assert.ok(
    (auditQueue.body as Array<{ handover_id: string }>).some(
      (h) => h.handover_id === hid
    )
  );

  // Strict validation rejects bad priority, javascript: ref link, bad attachment secret, and unknown proc req
  const badRef = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: {
        title: "Bad Ref",
        priority: "Urgent",
        references: [{ label: "XSS", url: "javascript:alert(1)" }],
      },
    },
    deps
  );
  assert.equal(badRef.statusCode, 400);

  const badProc = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/processes",
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: {
        name: "Bad Proc",
        department_id: "hazmat-loto",
        responsible_member_id: "lab-aris",
        required_requirement_ids: ["req-does-not-exist"],
      },
    },
    deps
  );
  assert.equal(badProc.statusCode, 400);

  const draftHo = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: { title: "Attachment Check", context: "Clean context" },
    },
    deps
  );
  const draftId = (draftHo.body as { handover_id: string }).handover_id;
  const badAttach = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${draftId}/attachments`,
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: {
        file_name: "notes.txt",
        content_type: "text/plain",
        size_bytes: 64,
        content_base64: Buffer.from("STRIPE=sk_live_1234567890abcdef1234", "utf8").toString(
          "base64"
        ),
      },
    },
    deps
  );
  assert.equal(badAttach.statusCode, 400);

  // Simulator catches backup_departing when assigned successor leaves while primary owner stays
  const engPreset = buildWorkspacePreset("devops-bus-factor");
  const backupLostSim = runGraduationSimulation({
    organisationId: engPreset.organisation_id,
    organisationName: engPreset.organisation_name,
    departments: engPreset.departments,
    members: engPreset.members,
    requirements: engPreset.requirements,
    processes: engPreset.processes,
    handovers: engPreset.handovers,
    departingMemberIds: ["eng-devon"],
  });
  const tfProc = backupLostSim.affected_processes.find(
    (p) => p.process_id === "proc-eng-release"
  );
  assert.ok(tfProc?.reasons.some((r) => r.code === "backup_departing"));

  // audit-export includes activity_events & coordinator_approved_by
  const auditRes = await handleApiRequest(
    {
      method: "GET",
      path: "/audit-export",
      query: {},
      headers: { authorization: `Bearer ${hanaToken}` },
      body: undefined,
    },
    deps
  );
  const auditPayload = auditRes.body as { activity_events: unknown[] };
  assert.ok(Array.isArray(auditPayload.activity_events));
  assert.ok(auditPayload.activity_events.length >= 2);
});

test("P0 hardening: /audit-export requires coordinator role and DSAR /privacy/export + /privacy/me anonymises PII", async () => {
  const store = new MemoryDataStore({ presetId: "plant-lab-compliance" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });
  const arisToken = await loginAs(deps, "lab-aris");

  const deniedExport = await handleApiRequest(
    {
      method: "GET",
      path: "/audit-export",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(deniedExport.statusCode, 403);

  const personalExport = await handleApiRequest(
    {
      method: "GET",
      path: "/privacy/export",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(personalExport.statusCode, 200);
  assert.equal(
    (personalExport.body as { member: { member_id: string } }).member.member_id,
    "lab-aris"
  );

  const eraseRes = await handleApiRequest(
    {
      method: "DELETE",
      path: "/privacy/me",
      query: {},
      headers: { authorization: `Bearer ${arisToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(eraseRes.statusCode, 200);
  assert.equal((eraseRes.body as { deleted: boolean }).deleted, true);

  const membersAfter = await store.listMembers();
  const erasedMember = membersAfter.find((m) => m.member_id === "lab-aris");
  assert.equal(erasedMember?.name, "Deleted User");
  assert.equal(erasedMember?.email, "deleted+lab-aris@redacted.invalid");
  assert.equal(erasedMember?.cognito_sub, null);
});
