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

test("CLI never echoes unknown or extra argument contents", () => {
  const secret = "sk_live_CLI_ARG_MUST_NOT_APPEAR_123456";
  const unknown = spawnSync(process.execPath, [cliPath, `--apikey=${secret}\ncontrol`], { encoding: "utf8" });
  const extra = spawnSync(process.execPath, [cliPath, "https://example.com/mcp", secret], { encoding: "utf8" });

  assert.equal(unknown.status, 64);
  assert.match(unknown.stderr, /Unknown option/);
  assert.doesNotMatch(unknown.stderr, /CLI_ARG_MUST_NOT_APPEAR|control/);
  assert.equal(extra.status, 64);
  assert.match(extra.stderr, /Unexpected positional argument/);
  assert.doesNotMatch(extra.stderr, /CLI_ARG_MUST_NOT_APPEAR/);
});

test("CLI requires explicit non-option values for value-taking flags", () => {
  const cases = [
    [["--token-env"], /Missing value for --token-env/],
    [["--token-env", "--timeout-ms", "100"], /Missing value for --token-env/],
    [["--token-env", "not-valid-name"], /Invalid value for --token-env/],
    [["--timeout-ms"], /Missing value for --timeout-ms/],
    [["--timeout-ms", "--pretty"], /Missing value for --timeout-ms/]
  ];

  for (const [args, expected] of cases) {
    const result = spawnSync(process.execPath, [cliPath, ...args], { encoding: "utf8" });
    assert.equal(result.status, 64);
    assert.match(result.stderr, expected);
  }
});
