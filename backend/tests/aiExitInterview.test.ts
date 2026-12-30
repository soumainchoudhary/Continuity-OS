import assert from "node:assert/strict";
import test from "node:test";
import { redactSecrets } from "../src/domain/aiValidation";
import { createApiDependencies, handleApiRequest } from "../src/handlers/api";
import { MemoryDataStore } from "../src/repositories/memoryStore";
import {
  BedrockAiService,
  type BedrockClientLike,
} from "../src/services/bedrockService";

test("AI Exit Interview: valid Bedrock response, invalid JSON, timeout, and edit-only authz", async () => {
  const store = new MemoryDataStore();
  const validClient: BedrockClientLike = {
    async send() {
      return {
        output: {
          message: {
            content: [
              {
                text: JSON.stringify({
                  status: "continue",
                  nextQuestion: "What concession limits require President approval?",
                  summary: "Outreach starts 10 weeks before showcase.",
                  knowledgeItems: [
                    {
                      title: "Outreach Timeline",
                      requirement_id: "req-spon-outreach",
                      content: "Begin sponsor outreach 10 weeks out.",
                      source_turn_index: 0,
                    },
                  ],
                  missingRequirements: [
                    {
                      requirement_id: "req-spon-negotiation",
                      reason: "Concession boundaries missing.",
                      suggested_follow_up:
                        "What concession limits require President approval?",
                    },
                  ],
                  warnings: [],
                }),
              },
            ],
          },
        },
      };
    },
  };

  const deps = createApiDependencies({
    mode: "local",
    bedrockEnabled: true,
    store,
    ai: new BedrockAiService(true, "anthropic.claude-3-haiku-20240307-v1:0", 5000, validClient),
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

  // Recipient Kai cannot initiate AI Exit Interview on Shared aster-exhibition
  const recipientDenied = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers/aster-exhibition/ai-interview",
      query: {},
      headers: { authorization: `Bearer ${kaiToken}` },
      body: {
        category: "Event Management",
        requirements: [],
        currentAnswer: "Should fail",
        history: [],
      },
    },
    deps
  );
  assert.equal(recipientDenied.statusCode, 403);

  // Sender Lina can run Exit Interview on Draft aster-sponsors
  const ok = await handleApiRequest(
    {
      method: "POST",
      path: "/handovers/aster-sponsors/ai-interview",
      query: {},
      headers: { authorization: `Bearer ${linaToken}` },
      body: {
        category: "Sponsorship",
        requirements: [
          { requirement_id: "req-spon-outreach", label: "Sponsor outreach" },
          { requirement_id: "req-spon-negotiation", label: "Negotiation" },
        ],
        currentAnswer: "We start sponsor outreach 10 weeks before the showcase.",
        history: [],
      },
    },
    deps
  );
  assert.equal(ok.statusCode, 200);
  const aiBody = ok.body as { source: string; nextQuestion: string };
  assert.equal(aiBody.source, "bedrock");
  assert.ok(aiBody.nextQuestion.includes("President"));

  // Invalid JSON & timeout return recoverable 502/503
  const badJson = new BedrockAiService(true, "m", 5000, {
    async send() {
      return { output: { message: { content: [{ text: "not json" }] } } };
    },
  });
  const handover = (await store.getHandoverById("aster-sponsors"))!;
  await assert.rejects(
    () =>
      badJson.conductExitInterview(handover, {
        category: "Sponsorship",
        requirements: [],
        currentAnswer: "Answer",
        history: [],
      }),
    /invalid JSON/i
  );

  const timeoutAi = new BedrockAiService(
    true,
    "m",
    20,
    {
      async send(_c, opts) {
        return await new Promise((_res, rej) => {
          const keepAlive = setTimeout(
            () => rej(new Error("fallback timeout")),
            500
          );
          opts?.abortSignal?.addEventListener(
            "abort",
            () => {
              clearTimeout(keepAlive);
              rej(new Error("timed out"));
            },
            { once: true }
          );
        });
      },
    },
    0
  );
  await assert.rejects(
    () =>
      timeoutAi.conductExitInterview(handover, {
        category: "Sponsorship",
        requirements: [],
        currentAnswer: "Answer",
        history: [],
      }),
    /unavailable/i
  );
});

test("AI Security: redacts AWS keys and password assignments before Bedrock call", () => {
  const { sanitized, warnings } = redactSecrets(
    "Key AKIA1234567890ABCDEF and password=secretpass"
  );
  assert.ok(!sanitized.includes("AKIA1234567890ABCDEF"));
  assert.ok(!sanitized.includes("secretpass"));
  assert.equal(warnings.length, 2);
});
