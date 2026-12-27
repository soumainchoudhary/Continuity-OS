import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

test(".env.example documents required Vite environment variables", () => {
  const envExample = fs.readFileSync(path.join(frontendRoot, ".env.example"), "utf8");
  for (const key of [
    "VITE_APP_MODE=",
    "VITE_API_BASE_URL=",
    "VITE_AWS_REGION=",
    "VITE_COGNITO_USER_POOL_ID=",
    "VITE_COGNITO_CLIENT_ID=",
  ]) {
    assert.match(envExample, new RegExp(`^${key}`, "m"), `Missing ${key} in .env.example`);
  }
});

test("vite.config.ts configures /api dev proxy to local backend", () => {
  const viteConfig = fs.readFileSync(path.join(frontendRoot, "vite.config.ts"), "utf8");
  assert.match(viteConfig, /"\/api"/);
  assert.match(viteConfig, /http:\/\/localhost:4000/);
});

test("frontend source files contain no hardcoded AWS access keys or demo passwords", () => {
  const files = walkFiles(path.join(frontendRoot, "src"));
  assert.ok(files.length >= 10, "Expected frontend source files to be present");

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /AKIA[0-9A-Z]{16}/, `Unexpected AWS access key in ${file}`);
    assert.doesNotMatch(
      content,
      /mock-token-silent-fallback/i,
      `Unexpected silent mock fallback in ${file}`
    );
  }
});

test("auth config separates local and aws modes safely", () => {
  const configSource = fs.readFileSync(path.join(frontendRoot, "src", "auth", "config.ts"), "utf8");
  assert.match(configSource, /VITE_APP_MODE === "aws" \? "aws" : "local"/);
  const cognitoSource = fs.readFileSync(path.join(frontendRoot, "src", "auth", "cognito.ts"), "utf8");
  assert.match(
    cognitoSource,
    /AWS Cognito User Pool ID and Client ID are required in AWS mode\./
  );
  assert.doesNotMatch(cognitoSource, /VITE_APP_MODE.*local.*mock/);
  assert.match(cognitoSource, /sessionStorage\.getItem/);
  assert.doesNotMatch(cognitoSource, /localStorage\.setItem/);
});

test("production vite build disables sourcemaps and security guards block unsafe URLs or secrets", async () => {
  const viteConfig = fs.readFileSync(path.join(frontendRoot, "vite.config.ts"), "utf8");
  assert.match(viteConfig, /sourcemap:\s*false/);

  const { detectSensitiveContent, assertSecureAwsApiBaseUrl } = await import("../src/security/guards.ts");
  assert.deepEqual(detectSensitiveContent(["Routine exhibition logistics check"]), []);
  assert.ok(detectSensitiveContent(["key AKIAIOSFODNN7EXAMPLE leaked"]).includes("AWS Access Key ID"));
  assert.ok(detectSensitiveContent(["-----BEGIN RSA PRIVATE KEY-----"]).includes("Private Key Block"));
  assert.throws(() => assertSecureAwsApiBaseUrl("http://insecure.example.com"), /non-HTTPS/);

  const amplifyYml = fs.readFileSync(path.join(frontendRoot, "..", "amplify.yml"), "utf8");
  assert.match(amplifyYml, /Strict-Transport-Security/);
  assert.match(amplifyYml, /Content-Security-Policy/);
});

test("production vite build strips local demo auth paths and emits no sourcemaps", async () => {
  const distAssetsDir = path.join(frontendRoot, "dist", "assets");
  if (!fs.existsSync(distAssetsDir)) return;
  const files = fs.readdirSync(distAssetsDir);
  assert.ok(files.some((f) => f.endsWith(".js")), "Expected compiled JS bundle in dist/assets");
  assert.equal(
    files.filter((f) => f.endsWith(".map")).length,
    0,
    "Production dist/assets must not emit .map sourcemaps"
  );
  for (const file of files.filter((f) => f.endsWith(".js"))) {
    const code = fs.readFileSync(path.join(distAssetsDir, file), "utf8");
    assert.doesNotMatch(
      code,
      /\/auth\/local-login|\/auth\/local-accounts|\/auth\/local-preset|Choose your identity/
    );
  }
});
