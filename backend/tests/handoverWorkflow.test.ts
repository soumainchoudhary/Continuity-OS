import assert from "node:assert/strict";
import test from "node:test";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { SEED_MEMBERS } from "../src/repositories/fixtures";
import {
  filterHandoversForOrganisation,
  matchProductionCognitoMember,
  MemoryDataStore,
} from "../src/repositories/memoryStore";
import { AuthService } from "../src/services/authService";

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

test("Handover lifecycle + requirement_ids: create, patch, attachment PendingUpload->Committed, share, ack, readiness recalculation", async () => {
  const store = new MemoryDataStore();
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const linaToken = await loginAs(deps, "aster-lina");
  const kaiToken = await loginAs(deps, "aster-kai");

  // 1. Create Draft linked to req-spon-negotiation (25 pts)
  const created = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {
        title: "Sponsorship Negotiation Strategy",
        description: "Concession boundaries and President sign-off",
        category: "Sponsorship",
        context: "Never discount Gold tier below 80% without President approval.",
        recipient_user_ids: ["aster-kai"],
        requirement_ids: ["req-spon-negotiation"],
      },
    },
    deps
  );
  assert.equal(created.statusCode, 201);
  const ho = created.body as { handover_id: string; updated_at: string };

  // 2. Patch draft with optimistic concurrency
  const patched = await handleApiRequest(
    {
      method: "PATCH",
      path: `/handovers/${ho.handover_id}`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {
        description: "Updated concession rules",
        expectedUpdatedAt: ho.updated_at,
      },
    },
    deps
  );
  assert.equal(patched.statusCode, 200);

  // 3. Attachment starts as PendingUpload and is hidden until committed
  const attCreate = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/attachments`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {
        file_name: "tiers.md",
        content_type: "text/markdown",
        size_bytes: 64,
      },
    },
    deps
  );
  assert.equal(attCreate.statusCode, 201);
  const attId = (
    attCreate.body as { attachment: { attachment_id: string; status: string } }
  ).attachment.attachment_id;
  assert.equal(
    (attCreate.body as { attachment: { status: string } }).attachment.status,
    "PendingUpload"
  );

  // Uncommitted attachment download blocked with 409
  const preDownload = await handleApiRequest(
    {
      method: "GET",
      path: `/handovers/${ho.handover_id}/attachments/${attId}`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(preDownload.statusCode, 409);

  // Commit attachment
  const commitRes = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/attachments/${attId}/commit`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(commitRes.statusCode, 200);

  // 4. Share with Kai
  const shared = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/share`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: { recipient_user_ids: ["aster-kai"] },
    },
    deps
  );
  assert.equal(shared.statusCode, 200);

  // Shared handover cannot be edited
  const editShared = await handleApiRequest(
    {
      method: "PATCH",
      path: `/handovers/${ho.handover_id}`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: { title: "Tamper" },
    },
    deps
  );
  assert.equal(editShared.statusCode, 409);

  // 5. Lina cannot self-acknowledge
  const selfAck = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/acknowledge`,
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {},
    },
    deps
  );
  assert.equal(selfAck.statusCode, 403);

  // 6. Kai acknowledges -> Sponsorship readiness increases 20% -> 45%
  const ack = await handleApiRequest(
    {
      method: "POST",
      path: `/handovers/${ho.handover_id}/acknowledge`,
      query: {},
      headers: { authorization: `Bearer ${kaiToken}` },
      body: {},
    },
    deps
  );
  assert.equal(ack.statusCode, 200);

  const readiness = await handleApiRequest(
    {
      method: "GET",
      path: "/readiness",
      query: { departmentId: "sponsorship" },
      headers: { authorization: `Bearer ${kaiToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(readiness.statusCode, 200);
  assert.equal(
    (readiness.body as { overall_readiness: number }).overall_readiness,
    45
  );

  // 7. Activity history & committed attachment visible in detail
  const detail = await handleApiRequest(
    {
      method: "GET",
      path: `/handovers/${ho.handover_id}`,
      query: {},
      headers: { authorization: `Bearer ${kaiToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(detail.statusCode, 200);
  const dBody = detail.body as {
    attachments: unknown[];
    activity: Array<{ event_type: string }>;
  };
  assert.equal(dBody.attachments.length, 1);
  assert.ok(dBody.activity.some((e) => e.event_type === "acknowledged"));
});

test("Security & RBAC: IDOR rejected, AWS mode rejects local tokens, Cognito sub strict matching", async () => {
  const store = new MemoryDataStore();
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });
  const noorToken = await loginAs(deps, "aster-noor");

  // Noor cannot view Lina's private draft aster-sponsors
  const idor = await handleApiRequest(
    {
      method: "GET",
      path: "/handovers/aster-sponsors",
      query: {},
      headers: { authorization: `Bearer ${noorToken}` },
      body: undefined,
    },
    deps
  );
  assert.equal(idor.statusCode, 403);

  // AWS mode strictly rejects local.* tokens
  const awsAuth = new AuthService(
    "aws",
    store,
    "unused",
    "us-east-1_Pool",
    "Client123"
  );
  await assert.rejects(
    () => awsAuth.authenticateBearer(`Bearer ${noorToken}`),
    /Valid Cognito JWT/
  );

  // Production cognito_sub matcher rejects unverified email-only match
  const mapped = SEED_MEMBERS.map((m) =>
    m.member_id === "aster-lina" ? { ...m, cognito_sub: "sub-lina-1" } : m
  );
  assert.equal(
    matchProductionCognitoMember(mapped, { userId: "sub-lina-1" }).member_id,
    "aster-lina"
  );
  assert.throws(() =>
    matchProductionCognitoMember(mapped, {
      userId: "sub-other",
      email: "kai.rao@asterrobotics.example",
    })
  );

  const filtered = filterHandoversForOrganisation(
    [
      {
        ...(await store.getHandoverById("aster-approvals"))!,
        sender_user_id: "unmapped-external",
        recipient_user_ids: ["unmapped-external-2"],
      },
      {
        ...(await store.getHandoverById("aster-approvals"))!,
        sender_user_id: "sub-lina-1",
      },
    ],
    mapped
  );
  assert.equal(filtered.length, 1);

  // Unknown requirement_ids and external recipient IDs are rejected
  const linaToken = await loginAs(deps, "aster-lina");
  const badReq = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: { title: "Bad req link", requirement_ids: ["req-does-not-exist"] },
    },
    deps
  );
  assert.equal(badReq.statusCode, 400);

  const badRecipient = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: { title: "Bad recipient", recipient_user_ids: ["external-intruder"] },
    },
    deps
  );
  assert.equal(badRecipient.statusCode, 400);
  assert.equal(badRecipient.headers?.["x-content-type-options"], "nosniff");
});
