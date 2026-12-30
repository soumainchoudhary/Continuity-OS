import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import { AuthService } from "../src/services/authService";
import {
  BedrockAiService,
  type BedrockClientLike,
} from "../src/services/bedrockService";

test("P2 AuthService uses ephemeral runtime secret instead of static hardcoded string", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const auth = new AuthService("local", store);
  const member = (await store.listMembers())[0];

  const payload = Buffer.from(
    JSON.stringify({
      userId: member.member_id,
      organisationId: member.organisation_id,
      exp: Date.now() + 60_000,
    })
  ).toString("base64url");
  const legacySig = createHmac("sha256", "local-dev-continuityos-secret")
    .update(payload)
    .digest("base64url");

  await assert.rejects(
    () => auth.authenticateBearer(`Bearer local.${payload}.${legacySig}`),
    /Invalid local token signature/
  );

  const validToken = auth.signLocalToken(member);
  const verified = await auth.authenticateBearer(`Bearer ${validToken}`);
  assert.equal(verified.userId, member.member_id);
});

test("P2 per-task toggle works for assigned recipient while Shared and blocks unrelated members", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const kaiLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-kai" },
    },
    deps
  );
  const kaiToken = (kaiLogin.body as { token: string }).token;

  const noorLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-noor" },
    },
    deps
  );
  const noorToken = (noorLogin.body as { token: string }).token;

  const exhibition = await store.getHandoverById("aster-exhibition");
  assert.ok(exhibition && exhibition.pending_tasks.length > 0);
  const taskId = exhibition.pending_tasks[0].id;

  const toggleRes = await handleApiRequest(
    {
      method: "PATCH",
      path: `/handovers/aster-exhibition/tasks/${taskId}`,
      query: {},
      headers: { authorization: `Bearer ${kaiToken}` },
      body: { status: "Done" },
    },
    deps
  );
  assert.equal(toggleRes.statusCode, 200);
  const updatedTask = (
    toggleRes.body as { pending_tasks: Array<{ id: string; status: string }> }
  ).pending_tasks.find((t) => t.id === taskId);
  assert.equal(updatedTask?.status, "Done");

  // Unrelated member Noor cannot toggle task
  const forbiddenRes = await handleApiRequest(
    {
      method: "PATCH",
      path: `/handovers/aster-exhibition/tasks/${taskId}`,
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: { status: "Pending" },
    },
    deps
  );
  assert.equal(forbiddenRes.statusCode, 403);
});

test("P2 coordinator delete protects referenced units/self and deletes unreferenced items", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const noorLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-noor" },
    },
    deps
  );
  const noorToken = (noorLogin.body as { token: string }).token;

  // Cannot delete referenced department
  const conflictDept = await handleApiRequest(
    {
      method: "DELETE",
      path: "/admin/departments/sponsorship",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(conflictDept.statusCode, 409);

  // Cannot delete self
  const conflictSelf = await handleApiRequest(
    {
      method: "DELETE",
      path: "/admin/members/aster-noor",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(conflictSelf.statusCode, 409);

  // Create and delete an unreferenced department
  await handleApiRequest(
    {
      method: "POST",
      path: "/admin/departments",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: { department_id: "temp-unit", name: "Temp Unit", description: "" },
    },
    deps
  );
  const deleted = await handleApiRequest(
    {
      method: "DELETE",
      path: "/admin/departments/temp-unit",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(deleted.statusCode, 200);
  assert.equal((deleted.body as { deleted: boolean }).deleted, true);
});

test("Critical blockers: duplicate member names get unique IDs, duplicate emails return 409, and oversized handovers are rejected", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const noorLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-noor" },
    },
    deps
  );
  const noorToken = (noorLogin.body as { token: string }).token;

  const firstAlex = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/members",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: {
        name: "Alex Smith",
        email: "alex1@aster.org",
        role_title: "Lead",
        designation: "incoming",
        department_id: "sponsorship",
      },
    },
    deps
  );
  assert.equal(firstAlex.statusCode, 200);

  const secondAlex = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/members",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: {
        name: "Alex Smith",
        email: "alex2@aster.org",
        role_title: "Lead",
        designation: "incoming",
        department_id: "sponsorship",
      },
    },
    deps
  );
  assert.equal(secondAlex.statusCode, 200);
  assert.notEqual(
    (firstAlex.body as { member_id: string }).member_id,
    (secondAlex.body as { member_id: string }).member_id
  );

  const dupEmail = await handleApiRequest(
    {
      method: "POST",
      path: "/admin/members",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: {
        name: "Another Person",
        email: "ALEX1@aster.org",
        role_title: "Lead",
        designation: "incoming",
        department_id: "sponsorship",
      },
    },
    deps
  );
  assert.equal(dupEmail.statusCode, 409);

  const oversizedContext = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: {
        title: "Too large",
        context: "x".repeat(32001),
      },
    },
    deps
  );
  assert.equal(oversizedContext.statusCode, 400);
});

test("High-priority fixes: all routes return x-request-id and DSAR export includes Acknowledged/Archived incoming handovers", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const kaiLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: { "x-request-id": "req-high-1" },
      body: { memberId: "aster-kai" },
    },
    deps
  );
  assert.equal(kaiLogin.headers?.["x-request-id"], "req-high-1");
  const kaiToken = (kaiLogin.body as { token: string }).token;

  const readinessRes = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: {},
      headers: {
        authorization: `Bearer ${kaiToken}`,
        "x-request-id": "req-high-2",
      },
      body: undefined,
    },
    deps
  );
  assert.equal(readinessRes.statusCode, 200);
  assert.equal(readinessRes.headers?.["x-request-id"], "req-high-2");

  // aster-approvals is Acknowledged with recipient aster-kai
  const exportRes = await handleApiRequest(
    {
      method: "GET",
      path: "/privacy/export",
      query: {},
      headers: {
        authorization: `Bearer ${kaiToken}`,
        "x-request-id": "req-high-3",
      },
      body: undefined,
    },
    deps
  );
  assert.equal(exportRes.statusCode, 200);
  assert.equal(exportRes.headers?.["x-request-id"], "req-high-3");
  const handovers = (
    exportRes.body as { handovers: Array<{ handover_id: string }> }
  ).handovers;
  assert.ok(
    handovers.some((h) => h.handover_id === "aster-approvals"),
    "Expected Acknowledged incoming handover in DSAR export"
  );
});

test("Medium blockers: AI summary caches per version, last coordinator cannot self-erase, and Draft handovers can be deleted", async () => {
  let bedrockCalls = 0;
  const mockClient: BedrockClientLike = {
    async send() {
      bedrockCalls += 1;
      return {
        output: {
          message: {
            content: [
              {
                text: JSON.stringify({
                  summary: "Cached summary",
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
  };
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: true,
    store,
    ai: new BedrockAiService(true, "m", 2000, mockClient, 0),
  });

  const linaLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-lina" },
    },
    deps
  );
  const linaToken = (linaLogin.body as { token: string }).token;

  const noorLogin = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-noor" },
    },
    deps
  );
  const noorToken = (noorLogin.body as { token: string }).token;

  // 1. AI summary caches for same updated_at
  await handleApiRequest(
    {
      method: "POST",
      path: "/handovers/aster-sponsors/ai-summary",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {},
    },
    deps
  );
  await handleApiRequest(
    {
      method: "POST",
      path: "/handovers/aster-sponsors/ai-summary",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(bedrockCalls, 1);

  // 2. Sole coordinator (aster-noor) cannot delete own account via /privacy/me
  const soleCoordErase = await handleApiRequest(
    {
      method: "DELETE",
      path: "/privacy/me",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(soleCoordErase.statusCode, 409);

  // 3. Draft handover can be deleted by sender, Shared handover cannot
  const delShared = await handleApiRequest(
    {
      method: "DELETE",
      path: "/handovers/aster-exhibition",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(delShared.statusCode, 409);

  const delDraft = await handleApiRequest(
    {
      method: "DELETE",
      path: "/handovers/aster-sponsors",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(delDraft.statusCode, 200);
  assert.equal((delDraft.body as { deleted: boolean }).deleted, true);
});
