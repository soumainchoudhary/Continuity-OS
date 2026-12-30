import { redactSecrets } from "../domain/aiValidation";

export type LogLevel = "info" | "warn" | "error";

function scrubValue(val: unknown): unknown {
  if (typeof val === "string") {
    return redactSecrets(val)
      .sanitized.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
  }
  if (Array.isArray(val)) {
    return val.map(scrubValue);
  }
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (/^(authorization|password|token|secret|cookie)$/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubValue(v);
      }
    }
    return out;
  }
  return val;
}

export function emitStructuredLog(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    service: "continuityos-api",
    event,
    ...(scrubValue(fields) as Record<string, unknown>),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}
