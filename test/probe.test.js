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
  assert.equal(publicEndpoint(new URL("https://example.com/mcp/route-secret?secret=yes#fragment")), "https://example.com");
});

test("SSE discovery responses are parsed as JSON-RPC messages", () => {
  const parsed = parseSse('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":"1","result":{"supportedVersions":["2026-07-28"]}}\n\n');

  assert.equal(parsed.id, "1");
  assert.deepEqual(parsed.result.supportedVersions, [PROTOCOL_VERSION]);
});

test("an SSE stream with multiple terminal responses is invalid", () => {
  const id = "expected";
  const good = {
    jsonrpc: "2.0",
    id,
    result: {
      resultType: "complete",
      supportedVersions: [PROTOCOL_VERSION],
      capabilities: {},
      ttlMs: 0,
      cacheScope: "private"
    }
  };
  const bad = { jsonrpc: "2.0", id, error: { code: -32603, message: "duplicate" } };
  const message = parseSse(`data: ${JSON.stringify(good)}\n\ndata: ${JSON.stringify(bad)}\n\n`);
  const finding = classifyResponse({
    status: 200,
    contentType: "text/event-stream",
    message,
    expectedId: id
  });

  assert.equal(finding.verdict, "invalid-json-rpc-response");
  assert.match(finding.signals.join(" "), /related notifications.*one terminal/i);
  assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
});

test("SSE rejects malformed data and forbidden preterminal messages", () => {
  const id = "expected";
  const final = {
    jsonrpc: "2.0",
    id,
    result: {
      resultType: "complete",
      supportedVersions: [PROTOCOL_VERSION],
      capabilities: {},
      ttlMs: 0,
      cacheScope: "private"
    }
  };
  const invalidPrefixes = [
    "data: not-json\n\n",
    'data: {"bogus":true}\n\n',
    'data: {"jsonrpc":"2.0","id":"server-request","method":"sampling/createMessage","params":{}}\n\n'
  ];

  for (const prefix of invalidPrefixes) {
    const message = parseSse(`${prefix}data: ${JSON.stringify(final)}\n\n`);
    const finding = classifyResponse({
      status: 200,
      contentType: "text/event-stream",
      message,
      expectedId: id
    });
    assert.equal(finding.verdict, "invalid-json-rpc-response");
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }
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
        capabilities: { tools: {} },
        ttlMs: 0,
        cacheScope: "private"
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

test("a modern result is ready only with a permitted transport content type", () => {
  const message = {
    jsonrpc: "2.0",
    id: "1",
    result: {
      resultType: "complete",
      supportedVersions: [PROTOCOL_VERSION],
      capabilities: {},
      ttlMs: 0,
      cacheScope: "private"
    }
  };

  for (const contentType of ["", "text/plain", "text/html; charset=utf-8"]) {
    const finding = classifyResponse({ status: 200, contentType, message, expectedId: "1" });
    assert.equal(finding.verdict, "modern-advertised-with-warnings");
    assert.match(finding.signals.join(" "), /content type must be application\/json or text\/event-stream/i);
    assert.equal(exitCodeForVerdict(finding.verdict), 2);
  }

  for (const contentType of ["Application/JSON; Charset=UTF-8", "TEXT/EVENT-STREAM; charset=utf-8"]) {
    const finding = classifyResponse({ status: 200, contentType, message, expectedId: "1" });
    assert.equal(finding.verdict, "modern-discovery-ready");
  }
});

test("malformed modern result shapes are never marked ready", () => {
  const arrayCapabilities = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "1",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: [],
        ttlMs: 0,
        cacheScope: "private"
      }
    }
  });
  const resultAndError = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "1",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: {},
        ttlMs: 0,
        cacheScope: "private"
      },
      error: { code: -32600, message: "also an error" }
    }
  });

  assert.equal(arrayCapabilities.verdict, "modern-advertised-with-warnings");
  assert.match(arrayCapabilities.signals.join(" "), /capabilities.*object/i);
  assert.notEqual(exitCodeForVerdict(arrayCapabilities.verdict), 0);
  assert.equal(resultAndError.verdict, "invalid-json-rpc-response");
  assert.match(resultAndError.signals.join(" "), /both result and error/i);
  assert.notEqual(exitCodeForVerdict(resultAndError.verdict), 0);
});

test("required discovery cache fields and version-array shape gate readiness", () => {
  const baseResult = {
    resultType: "complete",
    supportedVersions: [PROTOCOL_VERSION],
    capabilities: {},
    ttlMs: 0,
    cacheScope: "private"
  };
  const invalidResults = [
    { ...baseResult, ttlMs: -1 },
    { ...baseResult, ttlMs: 1.5 },
    { ...baseResult, ttlMs: "0" },
    { ...baseResult, ttlMs: Number.MAX_SAFE_INTEGER + 1 },
    { ...baseResult, cacheScope: "shared" },
    { ...baseResult, supportedVersions: [PROTOCOL_VERSION, 20260728] }
  ];

  for (const result of invalidResults) {
    const finding = classifyResponse({
      status: 200,
      contentType: "application/json",
      expectedId: "1",
      message: { jsonrpc: "2.0", id: "1", result }
    });
    assert.equal(finding.verdict, "modern-advertised-with-warnings");
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }

  const publicCache = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "1",
    message: { jsonrpc: "2.0", id: "1", result: { ...baseResult, ttlMs: 60_000, cacheScope: "public" } }
  });
  assert.equal(publicCache.verdict, "modern-discovery-ready");
});

test("known capability and optional discovery fields must match official shapes", () => {
  const baseResult = {
    resultType: "complete",
    supportedVersions: [PROTOCOL_VERSION],
    capabilities: {},
    ttlMs: 0,
    cacheScope: "private"
  };
  const malformedResults = [
    { ...baseResult, capabilities: { tools: "bad" } },
    { ...baseResult, capabilities: { tools: { listChanged: "yes" } } },
    { ...baseResult, capabilities: { experimental: [] } },
    { ...baseResult, capabilities: { experimental: { demo: [] } } },
    { ...baseResult, capabilities: { extensions: { "io.example/demo": [] } } },
    { ...baseResult, instructions: 123 },
    { ...baseResult, _meta: 123 },
    { ...baseResult, _meta: { "io.modelcontextprotocol/serverInfo": { name: "server" } } }
  ];

  for (const result of malformedResults) {
    const finding = classifyResponse({
      status: 200,
      contentType: "application/json",
      expectedId: "1",
      message: { jsonrpc: "2.0", id: "1", result }
    });
    assert.equal(finding.verdict, "modern-advertised-with-warnings");
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }

  const valid = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "1",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: {
        ...baseResult,
        capabilities: {
          tools: { listChanged: true },
          resources: { subscribe: false, listChanged: true },
          extensions: { "io.example/demo": {} }
        },
        instructions: "Use only authorized data.",
        _meta: {
          "io.modelcontextprotocol/serverInfo": {
            name: "fixture",
            version: "1.0.0",
            icons: [{ src: "https://example.test/icon.png", theme: "dark", sizes: ["48x48"] }]
          }
        }
      }
    }
  });
  assert.equal(valid.verdict, "modern-discovery-ready");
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
          capabilities: {},
          ttlMs: 0,
          cacheScope: "private"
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

test("malformed UnsupportedProtocolVersion errors cannot produce a high-confidence mismatch", () => {
  const base = {
    jsonrpc: "2.0",
    id: "1",
    error: {
      code: -32022,
      message: "Unsupported protocol version",
      data: { requested: PROTOCOL_VERSION, supported: ["2026-08-01"] }
    }
  };
  const cases = [
    { status: 200, message: base },
    { status: 400, message: { ...base, error: { code: -32022, message: "missing data" } } },
    { status: 400, message: { ...base, error: { ...base.error, message: undefined } } },
    { status: 400, message: { ...base, error: { ...base.error, data: { ...base.error.data, requested: "2026-08-01" } } } },
    { status: 400, message: { ...base, error: { ...base.error, data: { ...base.error.data, supported: [20260728] } } } }
  ];

  for (const item of cases) {
    const finding = classifyResponse({
      status: item.status,
      contentType: "application/json",
      expectedId: "1",
      message: item.message
    });
    assert.equal(finding.verdict, "invalid-json-rpc-response");
    assert.match(
      finding.signals.join(" "),
      /UnsupportedProtocolVersion.*required|JSON-RPC error member/i
    );
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }
});

test("arbitrary string protocol versions remain schema-valid without leaking into reports", () => {
  const draft = "DRAFT-2027-v1";
  const discovery = classifyResponse({
    status: 200,
    contentType: "application/json",
    expectedId: "1",
    message: {
      jsonrpc: "2.0",
      id: "1",
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION, draft],
        capabilities: {},
        ttlMs: 0,
        cacheScope: "private"
      }
    }
  });
  const mismatch = classifyResponse({
    status: 400,
    contentType: "application/json",
    expectedId: "1",
    message: {
      jsonrpc: "2.0",
      id: "1",
      error: {
        code: -32022,
        message: "Unsupported protocol version",
        data: { requested: PROTOCOL_VERSION, supported: [draft] }
      }
    }
  });

  assert.equal(discovery.verdict, "modern-discovery-ready");
  assert.deepEqual(discovery.supportedVersions, [PROTOCOL_VERSION]);
  assert.equal(mismatch.verdict, "modern-version-mismatch");
  assert.deepEqual(mismatch.supportedVersions, []);
});

test("malformed JSON-RPC error envelopes cannot produce protocol-era signals", () => {
  const cases = [
    { status: 404, error: { code: -32601 } },
    { status: 404, error: { code: -32601, message: 123 } },
    { status: 400, error: { message: "Missing session ID" } },
    { status: 400, error: { code: "bad", message: `Unsupported protocol ${PROTOCOL_VERSION}` } },
    { status: 400, error: null },
    { status: 400 }
  ];

  for (const item of cases) {
    const finding = classifyResponse({
      status: item.status,
      contentType: "application/json",
      expectedId: "1",
      message: {
        jsonrpc: "2.0",
        id: "1",
        ...(Object.hasOwn(item, "error") ? { error: item.error } : {})
      }
    });
    assert.equal(finding.verdict, "invalid-json-rpc-response");
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }
});

test("explicit old-version and session responses are migration signals", () => {
  const versionFinding = classifyResponse({
    status: 400,
    contentType: "application/json",
    expectedId: "expected",
    message: {
      jsonrpc: "2.0",
      id: "expected",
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
  assert.equal(sessionFinding.verdict, "legacy-era-signal");
  assert.equal(sessionFinding.confidence, "medium");
});

test("semantic error signals require a valid MCP response media type", () => {
  const cases = [
    {
      status: 400,
      contentType: "text/plain",
      error: {
        code: -32022,
        message: "Unsupported protocol version",
        data: { requested: PROTOCOL_VERSION, supported: ["2025-11-25"] }
      }
    },
    {
      status: 404,
      contentType: "text/plain",
      error: { code: -32601, message: "Method not found" }
    },
    {
      status: 400,
      contentType: "application/octet-stream",
      error: { code: -32000, message: `Unsupported protocol ${PROTOCOL_VERSION}` }
    }
  ];

  for (const item of cases) {
    const finding = classifyResponse({
      status: item.status,
      contentType: item.contentType,
      expectedId: "1",
      message: { jsonrpc: "2.0", id: "1", error: item.error }
    });
    assert.equal(finding.verdict, "indeterminate");
    assert.doesNotMatch(finding.signals.join(" "), /modern|legacy|explicitly rejected|method not found/i);
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }
});

test("mismatched error response IDs cannot support protocol-era conclusions", () => {
  for (const message of [
    {
      jsonrpc: "2.0",
      id: "other",
      error: {
        code: -32022,
        message: "Unsupported protocol version",
        data: { requested: PROTOCOL_VERSION, supported: ["2025-11-25"] }
      }
    },
    { jsonrpc: "2.0", error: { code: -32601, message: "Method not found" } },
    { jsonrpc: "2.0", id: null, error: { code: -32000, message: `Unsupported protocol ${PROTOCOL_VERSION}` } }
  ]) {
    const finding = classifyResponse({
      status: message.error.code === -32601 ? 404 : 400,
      contentType: "application/json",
      expectedId: "expected",
      message
    });
    assert.equal(finding.verdict, "invalid-json-rpc-response");
    assert.match(finding.signals.join(" "), /did not echo the probe request ID/i);
    assert.notEqual(exitCodeForVerdict(finding.verdict), 0);
  }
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
        capabilities: {},
        ttlMs: 0,
        cacheScope: "private"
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
        capabilities: {},
        ttlMs: 0,
        cacheScope: "private"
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

test("content-type parameters cannot switch JSON response parsing to SSE", async () => {
  const report = await probeEndpoint("https://example.test/mcp", {
    fetchImpl: async (_url, init) => {
      const id = JSON.parse(init.body).id;
      const message = {
        jsonrpc: "2.0",
        id,
        result: {
          resultType: "complete",
          supportedVersions: [PROTOCOL_VERSION],
          capabilities: {},
          ttlMs: 0,
          cacheScope: "private"
        }
      };
      return new Response(`data: ${JSON.stringify(message)}\n\n`, {
        status: 200,
        headers: { "content-type": 'application/json; profile="text/event-stream"' }
      });
    }
  });

  assert.equal(report.http.contentType, "application/json");
  assert.equal(report.verdict, "indeterminate");
  assert.notEqual(exitCodeForVerdict(report.verdict), 0);
});

test("authorization is sent when requested but never copied into the report", async () => {
  let receivedAuthorization;
  const report = await probeEndpoint("https://example.test/mcp/sk_live_PATH_MUST_NOT_APPEAR_123456?private=value", {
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
          "content-type": "application/sk_live_PATH_MUST_NOT_APPEAR_123456; echo=top-secret-token",
          location: "https://other.test/top-secret-token?private=value"
        }
      });
    }
  });

  assert.equal(receivedAuthorization, "Bearer top-secret-token");
  assert.equal(report.request.authorizationSent, true);
  assert.equal(report.endpoint, "https://example.test");
  assert.equal(report.request.endpointDisclosure, "origin-only");
  assert.doesNotMatch(JSON.stringify(report), /top-secret-token|private=value|sk_live_PATH_MUST_NOT_APPEAR_123456/);
  assert.deepEqual(report.supportedVersions, []);
  assert.equal(report.http.contentType, "other");
  assert.equal(report.http.location, null);
  assert.equal(report.bodyExcerpt, null);
});

test("authorization is never sent over remote cleartext HTTP", async () => {
  let fetchCalled = false;
  await assert.rejects(
    () => probeEndpoint("http://example.test/mcp", {
      allowHttp: true,
      token: "FAKE_CLEAR_TEXT_TOKEN_123456",
      fetchImpl: async () => {
        fetchCalled = true;
        return new Response();
      }
    }),
    /bearer token over remote cleartext HTTP/i
  );
  assert.equal(fetchCalled, false);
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
  const failed = await probeEndpoint("https://example.test/mcp/sk_live_NETWORK_PATH_MUST_NOT_APPEAR_123456?private=value", {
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
  assert.equal(failed.endpoint, "https://example.test");
  assert.equal(failed.request.endpointDisclosure, "origin-only");
  assert.doesNotMatch(JSON.stringify(failed), /network-secret|private=value|sk_live_NETWORK_PATH_MUST_NOT_APPEAR_123456/);
});
