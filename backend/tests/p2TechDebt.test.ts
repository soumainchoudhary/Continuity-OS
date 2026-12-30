import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import { AuthService } from "../src/services/authService";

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
