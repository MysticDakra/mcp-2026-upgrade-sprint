#!/usr/bin/env node

import process from "node:process";
import {
  DEFAULT_TIMEOUT_MS,
  PROTOCOL_VERSION,
  ProbeInputError,
  exitCodeForVerdict,
  probeEndpoint
} from "../src/probe.js";

const HELP = `mcp-2026-readiness — read-only MCP ${PROTOCOL_VERSION} discovery probe

Usage:
  mcp-2026-readiness <https://server.example/mcp> [options]

Options:
  --json                 Print the machine-readable report (default)
  --pretty               Print a concise human-readable summary
  --timeout-ms <number>  Request timeout (default: ${DEFAULT_TIMEOUT_MS})
  --token-env <name>     Read a bearer token from an environment variable
  --allow-http           Permit cleartext HTTP for non-loopback endpoints
  --help                 Show this help

Safety:
  Sends one server/discover request. It never lists or calls tools, follows
  redirects, prints bearer tokens, or sends them over remote cleartext HTTP.
  A passing result is discovery readiness, not full MCP conformance or a
  security certification.

Exit codes: 0 ready, 2 migration signal/warning, 3 indeterminate, 64 bad input.`;

function parseArgs(argv) {
  const parsed = {
    endpoint: undefined,
    json: true,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    tokenEnv: undefined,
    allowHttp: false,
    help: false
  };

  const takeValue = (index, option) => {
    const candidate = argv[index + 1];
    if (candidate === undefined || candidate.startsWith("-")) {
      throw new ProbeInputError(`Missing value for ${option}.`);
    }
    return candidate;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") parsed.help = true;
    else if (value === "--json") parsed.json = true;
    else if (value === "--pretty") parsed.json = false;
    else if (value === "--allow-http") parsed.allowHttp = true;
    else if (value === "--timeout-ms") parsed.timeoutMs = Number(takeValue(index++, "--timeout-ms"));
    else if (value === "--token-env") {
      parsed.tokenEnv = takeValue(index++, "--token-env");
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(parsed.tokenEnv)) {
        throw new ProbeInputError("Invalid value for --token-env; use an environment variable name.");
      }
    }
    else if (value.startsWith("-")) throw new ProbeInputError("Unknown option.");
    else if (!parsed.endpoint) parsed.endpoint = value;
    else throw new ProbeInputError("Unexpected positional argument.");
  }
  return parsed;
}

function printPretty(report) {
  const mark = report.verdict === "modern-discovery-ready" ? "READY" : "CHECK";
  process.stdout.write(`${mark}  ${report.endpoint}\n`);
  process.stdout.write(`Verdict: ${report.verdict} (${report.confidence} confidence)\n`);
  for (const signal of report.signals) process.stdout.write(`- ${signal}\n`);
  process.stdout.write(`Next: ${report.nextStep}\n`);
  process.stdout.write("Full conformance: not tested by this probe\n");
}

async function main() {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    if (!args.endpoint) throw new ProbeInputError("Missing MCP endpoint URL.");
    if (args.tokenEnv && !process.env[args.tokenEnv]) {
      throw new ProbeInputError("Selected token environment variable is empty or unavailable.");
    }

    const report = await probeEndpoint(args.endpoint, {
      timeoutMs: args.timeoutMs,
      allowHttp: args.allowHttp,
      token: args.tokenEnv ? process.env[args.tokenEnv] : undefined
    });
    if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else printPretty(report);
    return exitCodeForVerdict(report.verdict);
  } catch (error) {
    const message = error instanceof ProbeInputError ? error.message : String(error?.message ?? error);
    process.stderr.write(`Error: ${message}\n\n${HELP}\n`);
    return 64;
  }
}

process.exitCode = await main();
