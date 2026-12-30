import assert from "node:assert/strict";
import test from "node:test";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { emitStructuredLog } from "../src/observability/logger";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import {
  BedrockAiService,
  type BedrockClientLike,
} from "../src/services/bedrockService";

test("P1 /ready endpoint returns 200 with x-request-id when store is healthy and 503 when datastore fails", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });

  const okRes = await handleApiRequest(
    {
      method: "GET",
      path: "/ready",
      query: {},
      headers: { "x-request-id": "req-test-123" },
      body: undefined,
    },
    deps
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.headers?.["x-request-id"], "req-test-123");
  assert.equal((okRes.body as { status: string }).status, "ready");

  const brokenStore = new MemoryDataStore({ presetId: "aster-society" });
  brokenStore.listMembers = async () => {
    throw new Error("DynamoDB connection refused");
  };
  const brokenDeps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store: brokenStore,
  });
  const failRes = await handleApiRequest(
    {
      method: "GET",
      path: "/ready",
      query: {},
      headers: {},
      body: undefined,
    },
    brokenDeps
  );
  assert.equal(failRes.statusCode, 503);
  assert.equal((failRes.body as { error: string }).error, "NOT_READY");
});

test("P1 structured logger scrubs bearer tokens, AWS keys, emails, and secret fields", () => {
  const originalError = console.error;
  let captured = "";
  console.error = (msg?: unknown) => {
    captured = String(msg ?? "");
  };
  try {
    emitStructuredLog("error", "test_event", {
      authorization: "Bearer secret.jwt.token",
      email: "user@example.com",
      detail: "Failed with AKIA1234567890ABCDEF for alice@corp.io",
    });
  } finally {
    console.error = originalError;
  }

  const parsed = JSON.parse(captured) as Record<string, string>;
  assert.equal(parsed.authorization, "[REDACTED]");
  assert.equal(parsed.email, "[REDACTED_EMAIL]");
  assert.doesNotMatch(parsed.detail, /AKIA1234567890ABCDEF/);
  assert.doesNotMatch(parsed.detail, /alice@corp\.io/);
  assert.match(parsed.detail, /\[REDACTED_SECRET\]/);
});

test("P1 BedrockAiService retries transient errors and opens circuit breaker after 3 failures", async () => {
  let calls = 0;
  const flakyClient: BedrockClientLike = {
    async send() {
      calls += 1;
      if (calls === 1) {
        throw new Error("ThrottlingException");
      }
      return {
        output: {
          message: {
            content: [
              {
                text: JSON.stringify({
                  summary: "Recovered after retry",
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
  const ho = (await store.listHandoversBySender("aster-lina"))[0];
  const retryAi = new BedrockAiService(true, "m", 2000, flakyClient, 1);
  const summary = await retryAi.generateSummary(ho);
  assert.equal(summary.summary, "Recovered after retry");
  assert.equal(calls, 2);

  const alwaysFailClient: BedrockClientLike = {
    async send() {
      throw new Error("ServiceUnavailable");
    },
  };
  const cbAi = new BedrockAiService(true, "m", 2000, alwaysFailClient, 0);
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(() => cbAi.generateSummary(ho), /AI provider unavailable/);
  }
  await assert.rejects(
    () => cbAi.generateSummary(ho),
    /AI provider temporarily paused/
  );
});

test("P1 GET /handovers supports limit and cursor pagination headers", async () => {
  const store = new MemoryDataStore({ presetId: "aster-society" });
  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: false,
    store,
  });
  const loginRes = await handleApiRequest(
    {
      method: "POST",
      path: "/auth/local-login",
      query: {},
      headers: {},
      body: { memberId: "aster-lina" },
    },
    deps
  );
  const token = (loginRes.body as { token: string }).token;

  await handleApiRequest(
    {
      method: "POST",
      path: "/handovers",
      query: {},
      headers: { authorization: `Bearer ${token}` },
      body: { title: "Second Handover", context: "Extra context" },
    },
    deps
  );

  const page1 = await handleApiRequest(
    {
      method: "GET",
      path: "/handovers",
      query: { role: "outgoing", limit: "1", cursor: "0" },
      headers: { authorization: `Bearer ${token}` },
      body: undefined,
    },
    deps
  );
  assert.equal(page1.statusCode, 200);
  assert.equal((page1.body as unknown[]).length, 1);
  assert.equal(page1.headers?.["x-next-cursor"], "1");
});
