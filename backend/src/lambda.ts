import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
} from "aws-lambda";
import { createApiDependencies, handleApiRequest } from "./handlers/api";
import { DynamoDataStore } from "./repositories/dynamoStore";
import { MemoryDataStore } from "./repositories/memoryStore";
import type { AppMode } from "./types/domain";

const mode: AppMode = process.env.APP_MODE === "aws" ? "aws" : "local";
const bedrockEnabled =
  Boolean(process.env.BEDROCK_MODEL_ID?.trim()) ||
  process.env.BEDROCK_ENABLED === "true";

const store =
  mode === "aws" ? new DynamoDataStore() : new MemoryDataStore();

const deps = createApiDependencies({ mode, bedrockEnabled, store });

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyResultV2> {
  let parsedBody: unknown = undefined;
  if (event.body) {
    try {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body, "base64").toString("utf8")
        : event.body;
      parsedBody = JSON.parse(raw);
    } catch {
      return {
        statusCode: 400,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          error: "INVALID_JSON",
          message: "Malformed JSON request body.",
        }),
      };
    }
  }

  const authorizer = (
    event.requestContext as unknown as {
      authorizer?: { jwt?: { claims?: Record<string, unknown> } };
    }
  )?.authorizer;

  const requestId = event.requestContext.requestId || undefined;
  const res = await handleApiRequest(
    {
      method: event.requestContext.http.method,
      path: event.rawPath,
      query: event.queryStringParameters ?? {},
      headers: event.headers ?? {},
      body: parsedBody,
      requestId,
      gatewayClaims: authorizer?.jwt?.claims,
    },
    deps
  );

  return {
    statusCode: res.statusCode,
    headers: res.headers ?? { "content-type": "application/json" },
    body: res.body === null ? "" : JSON.stringify(res.body),
  };
}
