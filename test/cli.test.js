import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../bin/mcp-readiness.js", import.meta.url));

test("CLI help documents safety and exit codes", () => {
  const result = spawnSync(process.execPath, [cliPath, "--help"], { encoding: "utf8" });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /never lists or calls tools/i);
  assert.match(result.stdout, /Exit codes: 0 ready, 2 migration signal\/warning, 3 indeterminate/);
  assert.equal(result.stderr, "");
});

test("CLI rejects an endpoint containing credentials", () => {
  const result = spawnSync(process.execPath, [cliPath, "https://user:secret@example.com/mcp"], { encoding: "utf8" });

  assert.equal(result.status, 64);
  assert.match(result.stderr, /Do not place credentials in the URL/);
  assert.doesNotMatch(result.stdout, /secret/);
});
