import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import {
  PROTOCOL_VERSION,
  ProbeInputError,
  classifyResponse,
  createDiscoverRequest,
  exitCodeForVerdict,
  parseSse,
  probeEndpoint,
  publicEndpoint,
  validateEndpoint
} from "../src/probe.js";

test("the discovery request carries all required modern metadata", () => {
  const request = createDiscoverRequest("contract-1");

  assert.equal(request.method, "server/discover");
  assert.equal(request.params._meta["io.modelcontextprotocol/protocolVersion"], PROTOCOL_VERSION);
  assert.deepEqual(request.params._meta["io.modelcontextprotocol/clientCapabilities"], {});
  assert.equal(request.params._meta["io.modelcontextprotocol/clientInfo"].name, "mcp-2026-readiness");
});

test("endpoint validation protects credentials and cleartext remote requests", () => {
  assert.throws(() => validateEndpoint("not-a-url"), ProbeInputError);
  assert.throws(() => validateEndpoint("https://user:secret@example.com/mcp"), /credentials/i);
  assert.throws(() => validateEndpoint("http://example.com/mcp"), /cleartext/i);
  assert.equal(validateEndpoint("http://127.0.0.1:3000/mcp").protocol, "http:");
  assert.equal(publicEndpoint(new URL("https://example.com/mcp?secret=yes#fragment")), "https://example.com/mcp");
});

test("SSE discovery responses are parsed as JSON-RPC messages", () => {
  const parsed = parseSse('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":"1","result":{"supportedVersions":["2026-07-28"]}}\n\n');

  assert.equal(parsed.id, "1");
  assert.deepEqual(parsed.result.supportedVersions, [PROTOCOL_VERSION]);
});

test("a complete current discovery advertisement is ready but not conformance", () => {
  const finding = classifyResponse({
    status: 200,
    contentType: "application/json",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: { tools: {} }
      }
    }
  });

  assert.equal(finding.verdict, "modern-discovery-ready");
  assert.equal(finding.fullConformance, "not-tested");
  assert.equal(exitCodeForVerdict(finding.verdict), 0);
});

test("a claimed modern response missing required fields is not marked ready", () => {
  const finding = classifyResponse({
    status: 200,
    contentType: "application/json",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: { supportedVersions: [PROTOCOL_VERSION] }
    }
  });

  assert.equal(finding.verdict, "modern-advertised-with-warnings");
  assert.match(finding.signals.join(" "), /resultType=complete/);
  assert.equal(exitCodeForVerdict(finding.verdict), 2);
});

test("a modern-looking result on a non-success HTTP status is never ready", () => {
  for (const status of [400, 404, 418]) {
    const finding = classifyResponse({
      status,
      contentType: "application/json; charset=utf-8",
      expectedId: "1",
      message: {
        jsonrpc: "2.0",
        id: "1",
        result: {
          resultType: "complete",
          supportedVersions: [PROTOCOL_VERSION],
          capabilities: {}
        }
      }
    });

    assert.equal(finding.verdict, "unexpected-http-status");
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
    assert.equal(finding.http.contentType, "application/json");
  }
});

test("the structured modern version error is distinguished from legacy", () => {
  const finding = classifyResponse({
    status: 400,
    contentType: "application/json",
    message: {
      jsonrpc: "2.0",
      id: "1",
      error: {
        code: -32022,
        message: "Unsupported protocol version",
        data: { requested: PROTOCOL_VERSION, supported: ["2026-08-01"] }
      }
    }
  });

  assert.equal(finding.verdict, "modern-version-mismatch");
  assert.deepEqual(finding.supportedVersions, ["2026-08-01"]);
});

test("explicit old-version and session responses are migration signals", () => {
  const versionFinding = classifyResponse({
    status: 400,
    contentType: "application/json",
    expectedId: "expected",
    message: {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "Unsupported MCP-Protocol-Version: 2026-07-28. Supported versions: 2025-11-25, 2025-06-18"
      }
    }
  });
  const sessionFinding = classifyResponse({
    status: 400,
    contentType: "application/json",
    message: {
      jsonrpc: "2.0",
      id: "1",
      error: { code: -32600, message: "Bad Request: Missing session ID" }
    }
  });

  assert.equal(versionFinding.verdict, "legacy-era-signal");
  assert.equal(versionFinding.confidence, "high");
  assert.deepEqual(versionFinding.supportedVersions, ["2025-11-25", "2025-06-18"]);
  assert.match(versionFinding.signals.join(" "), /did not echo the probe request ID/);
  assert.equal(sessionFinding.verdict, "legacy-era-signal");
  assert.equal(sessionFinding.confidence, "medium");
});

test("authentication, availability, and HTML 404s are not protocol conclusions", () => {
  const unauthorized = classifyResponse({ status: 401, bodyText: "no bearer token" });
  const unavailable = classifyResponse({ status: 503, bodyText: "upstream unavailable" });
  const missing = classifyResponse({ status: 404, contentType: "text/html", bodyText: "<h1>Not found</h1>" });

  assert.equal(unauthorized.verdict, "authentication-required");
  assert.equal(unavailable.verdict, "server-error");
  assert.equal(missing.verdict, "endpoint-not-found");
  assert.match(unauthorized.nextStep, /not protocol evidence/i);
});

test("a response for a different JSON-RPC request is rejected", () => {
  const finding = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "expected",
    message: {
      jsonrpc: "2.0",
      id: "different",
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: {}
      }
    }
  });

  assert.equal(finding.verdict, "invalid-json-rpc-response");
  assert.equal(finding.fullConformance, "not-tested");
});

test("probe sends one read-only modern request with matching HTTP metadata", async () => {
  let observed;
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    observed = {
      method: request.method,
      headers: request.headers,
      body: JSON.parse(Buffer.concat(chunks).toString("utf8"))
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      jsonrpc: "2.0",
      id: observed.body.id,
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: {}
      }
    }));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();

  try {
    const report = await probeEndpoint(`http://127.0.0.1:${address.port}/mcp`);

    assert.equal(report.verdict, "modern-discovery-ready");
    assert.equal(report.request.stateChanging, false);
    assert.equal(report.request.toolsCalled, false);
    assert.equal(observed.method, "POST");
    assert.equal(observed.headers["mcp-protocol-version"], PROTOCOL_VERSION);
    assert.equal(observed.headers["mcp-method"], "server/discover");
    assert.deepEqual(observed.body.params._meta["io.modelcontextprotocol/clientCapabilities"], {});
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("authorization is sent when requested but never copied into the report", async () => {
  let receivedAuthorization;
  const report = await probeEndpoint("https://example.test/mcp?private=value", {
    token: "top-secret-token",
    fetchImpl: async (_url, init) => {
      receivedAuthorization = init.headers.authorization;
      const id = JSON.parse(init.body).id;
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: "server echoed top-secret-token",
          data: { supported: ["top-secret-token"] }
        }
      }), {
        status: 400,
        headers: {
          "content-type": "application/json; echo=top-secret-token",
          location: "https://other.test/top-secret-token?private=value"
        }
      });
    }
  });

  assert.equal(receivedAuthorization, "Bearer top-secret-token");
  assert.equal(report.request.authorizationSent, true);
  assert.equal(report.endpoint, "https://example.test/mcp");
  assert.doesNotMatch(JSON.stringify(report), /top-secret-token|private=value/);
  assert.deepEqual(report.supportedVersions, []);
  assert.equal(report.http.contentType, "application/json");
  assert.equal(report.http.location, null);
  assert.equal(report.bodyExcerpt, null);
});

test("redirects are not followed and network failures stay indeterminate", async () => {
  let redirectMode;
  const redirected = await probeEndpoint("https://example.test/mcp", {
    token: "redirect-secret",
    fetchImpl: async (_url, init) => {
      redirectMode = init.redirect;
      return new Response("redirect-secret", {
        status: 302,
        headers: { location: "https://other.test/redirect-secret?credential=redirect-secret" }
      });
    }
  });
  const failed = await probeEndpoint("https://example.test/mcp", {
    token: "network-secret",
    fetchImpl: async () => { throw new Error("connection refused for network-secret?private=value"); }
  });

  assert.equal(redirectMode, "manual");
  assert.equal(redirected.verdict, "redirect-not-followed");
  assert.equal(redirected.http.location, null);
  assert.equal(redirected.bodyExcerpt, null);
  assert.doesNotMatch(JSON.stringify(redirected), /redirect-secret|credential=/);
  assert.equal(failed.verdict, "network-error");
  assert.match(failed.signals[0], /failed before a complete response/i);
  assert.doesNotMatch(JSON.stringify(failed), /network-secret|private=value/);
});
