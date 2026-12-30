import { createServer } from "node:http";
import { URL } from "node:url";
import { createApiDependencies, handleApiRequest } from "./handlers/api";
import { MemoryDataStore } from "./repositories/memoryStore";
import type { AppMode } from "./types/domain";

const port = Number(process.env.PORT ?? 4000);
const mode: AppMode = process.env.APP_MODE === "aws" ? "aws" : "local";
const bedrockEnabled = process.env.BEDROCK_ENABLED === "true";

const store = new MemoryDataStore();
const deps = createApiDependencies({ mode, bedrockEnabled, store });

const server = createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET,POST,PATCH,PUT,OPTIONS");
  res.setHeader("access-control-allow-headers", "Content-Type,Authorization");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const MAX_BODY_BYTES = 16 * 1024 * 1024;
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      res.writeHead(413, {
        "content-type": "application/json",
        "x-content-type-options": "nosniff",
      });
      res.end(
        JSON.stringify({
          error: "PAYLOAD_TOO_LARGE",
          message: "Request body exceeds 16 MiB limit.",
        })
      );
      return;
    }
    chunks.push(buf);
  }
  const rawBody = Buffer.concat(chunks).toString("utf8");
  let parsedBody: unknown = undefined;
  if (rawBody.trim()) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: "INVALID_JSON",
          message: "Malformed JSON request body.",
        })
      );
      return;
    }
  }

  const query: Record<string, string | undefined> = {};
  url.searchParams.forEach((v, k) => {
    query[k] = v;
  });

  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k] = Array.isArray(v) ? v[0] : v;
  }

  const result = await handleApiRequest(
    {
      method: req.method ?? "GET",
      path: url.pathname,
      query,
      headers,
      body: parsedBody,
      requestId: headers["x-request-id"],
    },
    deps
  );

  res.writeHead(result.statusCode, result.headers ?? {});
  if (result.rawBuffer) {
    res.end(result.rawBuffer);
  } else if (result.body !== null && result.body !== undefined) {
    res.end(JSON.stringify(result.body));
  } else {
    res.end();
  }
});

server.listen(port, () => {
  console.log(
    `[ContinuityOS Backend] http://localhost:${port} (mode=${mode}, bedrockEnabled=${bedrockEnabled})`
  );
});
