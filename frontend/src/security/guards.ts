export function isSafeDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin === window.location.origin) {
      return parsed.pathname.startsWith("/") && parsed.protocol === window.location.protocol;
    }
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function assertSecureAwsApiBaseUrl(apiBaseUrl: string): void {
  if (!apiBaseUrl || apiBaseUrl.startsWith("/")) {
    throw new Error(
      "VITE_API_BASE_URL must be an explicit HTTPS API Gateway URL in AWS mode."
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(apiBaseUrl);
  } catch {
    throw new Error("Invalid VITE_API_BASE_URL configuration.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error(
      "Refusing to transmit bearer tokens over an unencrypted non-HTTPS API URL."
    );
  }
}

const SECRET_RULES: Array<{ label: string; pattern: RegExp }> = [
  { label: "AWS Access Key ID", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "Private Key Block", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    label: "JWT Bearer Token",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  },
  {
    label: "GitHub Token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  },
  {
    label: "Stripe Secret Key",
    pattern: /\b[sr]k_(?:live|test)_[0-9a-zA-Z]{16,}\b/,
  },
  { label: "Slack Token", pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  {
    label: "Database Credential URI",
    pattern: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@[^\s]+/i,
  },
  {
    label: "Hardcoded Credential Assignment",
    pattern: /\b(?:password|passwd|client_secret|secret_key|api_key)\s*[:=]\s*["']?[^\s"']{6,}/i,
  },
];

export function detectSensitiveContent(fields: Array<string | undefined>): string[] {
  const combined = fields.filter(Boolean).join("\n");
  if (!combined.trim()) return [];
  const findings: string[] = [];
  for (const rule of SECRET_RULES) {
    if (rule.pattern.test(combined)) {
      findings.push(rule.label);
    }
  }
  return findings;
}
