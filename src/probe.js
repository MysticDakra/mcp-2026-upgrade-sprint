import { performance } from "node:perf_hooks";

export const PROTOCOL_VERSION = "2026-07-28";
export const DEFAULT_TIMEOUT_MS = 8_000;
export const MAX_RESPONSE_BYTES = 1_048_576;
export const PROBE_VERSION = "0.1.2";

const JSON_RPC_METHOD_NOT_FOUND = -32601;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;

export class ProbeInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "ProbeInputError";
  }
}

export function createDiscoverRequest(id = "mcp-readiness-1") {
  return {
    jsonrpc: "2.0",
    id,
    method: "server/discover",
    params: {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
        "io.modelcontextprotocol/clientInfo": {
          name: "mcp-2026-readiness",
          version: PROBE_VERSION
        },
        "io.modelcontextprotocol/clientCapabilities": {}
      }
    }
  };
}

function isLoopback(hostname) {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

export function validateEndpoint(rawEndpoint, { allowHttp = false } = {}) {
  let endpoint;
  try {
    endpoint = new URL(rawEndpoint);
  } catch {
    throw new ProbeInputError("Endpoint must be a valid absolute URL.");
  }

  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new ProbeInputError("Endpoint must use https:// (or http:// for local testing).");
  }
  if (endpoint.username || endpoint.password) {
    throw new ProbeInputError("Do not place credentials in the URL. Use --token-env instead.");
  }
  if (endpoint.hash) {
    endpoint.hash = "";
  }
  if (endpoint.protocol === "http:" && !allowHttp && !isLoopback(endpoint.hostname)) {
    throw new ProbeInputError("Refusing cleartext remote HTTP. Use HTTPS or explicitly pass --allow-http.");
  }
  return endpoint;
}

export function publicEndpoint(endpoint) {
  // Paths are attacker/user-controlled and sometimes contain route secrets.
  // Record only the origin; the caller already knows the exact path it chose.
  return endpoint.origin;
}

function parseJson(text) {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseSse(text) {
  const events = text.split(/\r?\n\r?\n/);
  let firstMessage;
  let terminalMessage;
  for (const event of events) {
    const dataLines = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"));
    if (!dataLines.length) continue;
    const data = dataLines
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    const parsed = parseJson(data);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { jsonrpc: "2.0", __mcpReadinessParseError: "invalid-sse-data" };
    }
    if (terminalMessage) {
      return { jsonrpc: "2.0", __mcpReadinessParseError: "message-after-terminal" };
    }
    firstMessage ??= parsed;
    if (Object.hasOwn(parsed, "result") || Object.hasOwn(parsed, "error")) {
      terminalMessage = parsed;
      continue;
    }
    const validNotification = parsed.jsonrpc === "2.0"
      && typeof parsed.method === "string"
      && !Object.hasOwn(parsed, "id")
      && (!Object.hasOwn(parsed, "params")
        || (parsed.params !== null && typeof parsed.params === "object" && !Array.isArray(parsed.params)));
    if (!validNotification) {
      return { jsonrpc: "2.0", __mcpReadinessParseError: "invalid-preterminal-message" };
    }
  }
  return terminalMessage ?? firstMessage;
}

function versionsFromText(value) {
  const text = String(value ?? "");
  const advertised = text.match(/\bsupported(?: protocol)? versions?\s*:\s*([^.;)\]]+)/i)?.[1] ?? "";
  const matches = advertised.match(/20\d{2}-\d{2}-\d{2}/g) ?? [];
  return [...new Set(matches)].slice(0, 20);
}

// Reports only expose date-shaped version identifiers. The protocol schema
// permits arbitrary strings (including draft identifiers), so validation is
// handled separately; this sanitizer prevents an untrusted endpoint from
// echoing arbitrary response text into a saved report.
function cleanVersions(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values
    .filter((item) => typeof item === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(item))
    .slice(0, 20))];
}

function hasValidProtocolVersionArray(values) {
  return Array.isArray(values) && values.every((item) => typeof item === "string");
}

function getSupportedVersions(message) {
  const advertised = cleanVersions(message?.result?.supportedVersions);
  if (advertised.length) return advertised;
  const structuredError = cleanVersions(message?.error?.data?.supported);
  if (structuredError.length) return structuredError;
  return versionsFromText(message?.error?.message);
}

function normalizedContentType(value) {
  const mediaType = String(value ?? "").split(";", 1)[0].trim().toLowerCase();
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mediaType)) return null;
  const safeTypes = new Set([
    "application/json",
    "text/event-stream",
    "text/html",
    "text/plain",
    "application/octet-stream"
  ]);
  return safeTypes.has(mediaType) ? mediaType : "other";
}

function isJsonObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValidServerCapabilities(capabilities) {
  if (!isJsonObject(capabilities)) return false;

  for (const name of ["logging", "completions", "prompts", "resources", "tools", "experimental", "extensions"]) {
    if (Object.hasOwn(capabilities, name) && !isJsonObject(capabilities[name])) return false;
  }
  for (const name of ["prompts", "tools"]) {
    const capability = capabilities[name];
    if (capability && Object.hasOwn(capability, "listChanged")
      && typeof capability.listChanged !== "boolean") return false;
  }
  const resources = capabilities.resources;
  if (resources) {
    for (const flag of ["subscribe", "listChanged"]) {
      if (Object.hasOwn(resources, flag) && typeof resources[flag] !== "boolean") return false;
    }
  }
  for (const name of ["experimental", "extensions"]) {
    const map = capabilities[name];
    if (map && !Object.values(map).every(isJsonObject)) return false;
  }
  return true;
}

function hasValidImplementation(value) {
  if (!isJsonObject(value) || typeof value.name !== "string" || typeof value.version !== "string") {
    return false;
  }
  for (const name of ["title", "description", "websiteUrl"]) {
    if (Object.hasOwn(value, name) && typeof value[name] !== "string") return false;
  }
  if (Object.hasOwn(value, "icons")) {
    if (!Array.isArray(value.icons)) return false;
    for (const icon of value.icons) {
      if (!isJsonObject(icon) || typeof icon.src !== "string") return false;
      if (Object.hasOwn(icon, "mimeType") && typeof icon.mimeType !== "string") return false;
      if (Object.hasOwn(icon, "sizes")
        && (!Array.isArray(icon.sizes) || !icon.sizes.every((size) => typeof size === "string"))) return false;
      if (Object.hasOwn(icon, "theme") && !["light", "dark"].includes(icon.theme)) return false;
    }
  }
  return true;
}

function hasValidOptionalDiscoveryFields(result) {
  if (Object.hasOwn(result, "instructions") && typeof result.instructions !== "string") return false;
  if (!Object.hasOwn(result, "_meta")) return true;
  if (!isJsonObject(result._meta)) return false;
  const serverInfo = result._meta["io.modelcontextprotocol/serverInfo"];
  return serverInfo === undefined || hasValidImplementation(serverInfo);
}

function baseFinding({ status, contentType, message }) {
  return {
    verdict: "indeterminate",
    confidence: "low",
    targetProtocol: PROTOCOL_VERSION,
    supportedVersions: getSupportedVersions(message),
    http: {
      status,
      contentType: normalizedContentType(contentType),
      // Redirect targets and response bodies are deliberately omitted because
      // an untrusted server can place credentials in either surface.
      location: null
    },
    signals: [],
    nextStep: "Inspect the endpoint and retry before drawing a protocol conclusion.",
    fullConformance: "not-tested",
    bodyExcerpt: null
  };
}

export function classifyResponse({ status, contentType = "", message, expectedId }) {
  const finding = baseFinding({ status, contentType, message });
  const errorCode = message?.error?.code;
  const errorMessage = String(message?.error?.message ?? "");
  const supported = finding.supportedVersions;
  const validJsonRpc = !message || message.jsonrpc === "2.0";
  const matchingId = !message || expectedId === undefined || message.id === expectedId;
  const hasResult = Boolean(message && Object.hasOwn(message, "result"));
  const hasError = Boolean(message && Object.hasOwn(message, "error"));
  const validErrorEnvelope = !hasError || (
    isJsonObject(message.error)
    && Number.isSafeInteger(message.error.code)
    && typeof message.error.message === "string"
  );
  const validTransportContentType = ["application/json", "text/event-stream"]
    .includes(finding.http.contentType);
  const validUnsupportedVersionError = status === 400
    && errorCode === UNSUPPORTED_PROTOCOL_VERSION
    && isJsonObject(message?.error)
    && typeof message.error.message === "string"
    && isJsonObject(message.error.data)
    && message.error.data.requested === PROTOCOL_VERSION
    && hasValidProtocolVersionArray(message.error.data.supported);

  if (status === 401 || status === 403) {
    return {
      ...finding,
      verdict: "authentication-required",
      confidence: "high",
      signals: [`HTTP ${status} blocks unauthenticated discovery.`],
      nextStep: "Retry with an authorized read-only token; this response is not protocol evidence."
    };
  }

  if (status >= 300 && status < 400) {
    return {
      ...finding,
      verdict: "redirect-not-followed",
      confidence: "high",
      signals: ["The endpoint redirected; the probe did not follow it or forward authorization."],
      nextStep: "Verify the registry endpoint and probe the canonical HTTPS MCP URL directly."
    };
  }

  if (status >= 500) {
    return {
      ...finding,
      verdict: "server-error",
      confidence: "high",
      signals: [`The endpoint returned HTTP ${status}.`],
      nextStep: "Restore endpoint availability, then rerun the protocol probe."
    };
  }

  if (message?.__mcpReadinessParseError) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The SSE stream did not contain only related notifications followed by one terminal JSON-RPC response."],
      nextStep: "Correct the request-scoped SSE message sequence, then rerun the probe."
    };
  }

  if (message && !validJsonRpc) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The response did not contain a JSON-RPC 2.0 envelope."],
      nextStep: "Correct the response envelope or intermediary behavior, then rerun the probe."
    };
  }

  if (message && hasResult && hasError) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The JSON-RPC response contained both result and error members."],
      nextStep: "Return exactly one of result or error, then rerun the probe."
    };
  }

  if (message && !hasResult && !hasError) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The JSON-RPC response contained neither a result nor an error member."],
      nextStep: "Return exactly one of result or error, then rerun the probe."
    };
  }

  if (message && (hasResult || hasError) && !matchingId) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The JSON-RPC response did not echo the probe request ID."],
      nextStep: "Correct response correlation, then rerun the probe before drawing an era conclusion."
    };
  }


  if (message && hasError && !validErrorEnvelope) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The JSON-RPC error member was not an object with an integer code and string message."],
      nextStep: "Correct the JSON-RPC error object, then rerun the probe before drawing an era conclusion."
    };
  }

  if (errorCode === UNSUPPORTED_PROTOCOL_VERSION && !validUnsupportedVersionError) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The UnsupportedProtocolVersion error did not match its required HTTP and data shape."],
      nextStep: "Return HTTP 400 with the requested version and a valid supported-version array, then retry."
    };
  }

  if (status >= 200 && status < 300 && message?.result && matchingId && supported.includes(PROTOCOL_VERSION)) {
    const warnings = [];
    if (!validTransportContentType) {
      warnings.push("Response content type must be application/json or text/event-stream.");
    }
    if (message.result.resultType !== "complete") warnings.push("Discovery result is missing resultType=complete.");
    if (!hasValidServerCapabilities(message.result.capabilities)) {
      warnings.push("Discovery capabilities do not match the official object shapes.");
    }
    if (!hasValidProtocolVersionArray(message.result.supportedVersions)
      || message.result.supportedVersions.length === 0) {
      warnings.push("Discovery result has an invalid supportedVersions array.");
    }
    if (!Number.isSafeInteger(message.result.ttlMs) || message.result.ttlMs < 0) {
      warnings.push("Discovery result is missing a non-negative integer ttlMs.");
    }
    if (!["private", "public"].includes(message.result.cacheScope)) {
      warnings.push("Discovery result is missing cacheScope=private or cacheScope=public.");
    }
    if (!hasValidOptionalDiscoveryFields(message.result)) {
      warnings.push("Discovery result has malformed optional instructions or metadata.");
    }
    return {
      ...finding,
      verdict: warnings.length ? "modern-advertised-with-warnings" : "modern-discovery-ready",
      confidence: warnings.length ? "medium" : "high",
      signals: [
        `server/discover advertises ${PROTOCOL_VERSION}.`,
        ...warnings
      ],
      nextStep: warnings.length
        ? "Correct the discovery response, then run the official conformance suite."
        : "Run the official MCP conformance suite; discovery readiness alone is not conformance."
    };
  }

  if (validUnsupportedVersionError && validTransportContentType) {
    return {
      ...finding,
      verdict: "modern-version-mismatch",
      confidence: "high",
      signals: [
        "The server returned the modern UnsupportedProtocolVersion error (-32022).",
        ...(supported.length ? [`Advertised versions: ${supported.join(", ")}.`] : []),
        ...(!matchingId ? ["The error response did not echo the probe request ID."] : [])
      ],
      nextStep: `Add ${PROTOCOL_VERSION} support or use a mutually supported modern revision.`
    };
  }

  const explicitVersionRejection = /unsupported[^.\n]*protocol[^.\n]*2026-07-28|unsupported[^.\n]*2026-07-28/i.test(errorMessage);
  const oldLifecycleSignal = /missing session id|no valid session id|initialization request|must initialize|not initialized/i.test(errorMessage);
  if (validTransportContentType
    && (explicitVersionRejection || oldLifecycleSignal || errorCode === JSON_RPC_METHOD_NOT_FOUND)) {
    const signals = [];
    if (explicitVersionRejection) signals.push(`The server explicitly rejected ${PROTOCOL_VERSION}.`);
    if (oldLifecycleSignal) signals.push("The response requires the legacy initialization/session lifecycle.");
    if (errorCode === JSON_RPC_METHOD_NOT_FOUND) signals.push("server/discover returned JSON-RPC method not found (-32601).");
    if (supported.length) signals.push(`Observed version strings: ${supported.join(", ")}.`);
    if (!matchingId) signals.push("The error response did not echo the probe request ID.");
    return {
      ...finding,
      verdict: "legacy-era-signal",
      confidence: explicitVersionRejection ? "high" : "medium",
      signals,
      nextStep: "Confirm in source and with the official conformance suite before planning a dual-era migration."
    };
  }

  if (status === 404 && !message) {
    return {
      ...finding,
      verdict: "endpoint-not-found",
      confidence: "high",
      signals: ["HTTP 404 did not contain a JSON-RPC response."],
      nextStep: "Confirm the endpoint path or registry metadata; no protocol conclusion is possible."
    };
  }

  if (message && !matchingId) {
    return {
      ...finding,
      verdict: "invalid-json-rpc-response",
      confidence: "high",
      signals: ["The JSON-RPC response did not echo the probe request ID."],
      nextStep: "Correct the response envelope or intermediary behavior, then rerun the probe."
    };
  }

  if (message?.result && (status < 200 || status >= 300)) {
    return {
      ...finding,
      verdict: "unexpected-http-status",
      confidence: "high",
      signals: [`A JSON-RPC result arrived with non-success HTTP status ${status}.`],
      nextStep: "Correct the HTTP response status, then rerun discovery before drawing a readiness conclusion."
    };
  }

  if (!message) {
    return {
      ...finding,
      signals: ["The response was not a recognized JSON-RPC JSON or SSE message."],
      nextStep: "Verify the endpoint, proxy behavior, and response content type before retrying."
    };
  }

  return {
    ...finding,
    confidence: "medium",
    signals: [
      `The endpoint returned JSON-RPC${Number.isInteger(errorCode) ? ` error ${errorCode}` : ""}, but not decisive era evidence.`
    ],
    nextStep: "Inspect the error and server source; do not classify this server from the probe alone."
  };
}

async function readBodyLimited(response, maxBytes = MAX_RESPONSE_BYTES) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let output = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel("response-too-large");
        throw new Error(`Response exceeded ${maxBytes} bytes.`);
      }
      output += decoder.decode(value, { stream: true });
    }
    output += decoder.decode();
    return output;
  } finally {
    reader.releaseLock();
  }
}

function redactExactSecrets(value, secrets) {
  if (typeof value === "string") {
    return secrets.reduce(
      (output, secret) => output.split(secret).join("[REDACTED]"),
      value
    );
  }
  if (Array.isArray(value)) return value.map((item) => redactExactSecrets(item, secrets));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactExactSecrets(item, secrets)])
    );
  }
  return value;
}

function protectedReport(report, token) {
  const secrets = typeof token === "string" && token.length ? [token] : [];
  return secrets.length ? redactExactSecrets(report, secrets) : report;
}

export async function probeEndpoint(rawEndpoint, options = {}) {
  const endpoint = validateEndpoint(rawEndpoint, options);
  if (options.token && endpoint.protocol === "http:" && !isLoopback(endpoint.hostname)) {
    throw new ProbeInputError("Refusing to send a bearer token over remote cleartext HTTP.");
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) {
    throw new ProbeInputError("Timeout must be between 100 and 60000 milliseconds.");
  }

  const id = `mcp-readiness-${crypto.randomUUID()}`;
  const request = createDiscoverRequest(id);
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": "server/discover"
  };
  if (options.token) headers.authorization = `Bearer ${options.token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("probe-timeout")), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await (options.fetchImpl ?? fetch)(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      redirect: "manual",
      signal: controller.signal
    });
    const bodyText = await readBodyLimited(response, options.maxResponseBytes);
    const contentType = response.headers.get("content-type") ?? "";
    const message = normalizedContentType(contentType) === "text/event-stream"
      ? parseSse(bodyText)
      : parseJson(bodyText);
    const finding = classifyResponse({
      status: response.status,
      contentType,
      message,
      expectedId: id
    });
    return protectedReport({
      schemaVersion: "1.0",
      probeVersion: PROBE_VERSION,
      checkedAt: new Date().toISOString(),
      endpoint: publicEndpoint(endpoint),
      latencyMs: Math.round(performance.now() - startedAt),
      request: {
        method: "server/discover",
        stateChanging: false,
        toolsCalled: false,
        authorizationSent: Boolean(options.token),
        endpointDisclosure: "origin-only"
      },
      ...finding
    }, options.token);
  } catch (error) {
    const timedOut = controller.signal.aborted;
    return protectedReport({
      schemaVersion: "1.0",
      probeVersion: PROBE_VERSION,
      checkedAt: new Date().toISOString(),
      endpoint: publicEndpoint(endpoint),
      latencyMs: Math.round(performance.now() - startedAt),
      request: {
        method: "server/discover",
        stateChanging: false,
        toolsCalled: false,
        authorizationSent: Boolean(options.token),
        endpointDisclosure: "origin-only"
      },
      verdict: timedOut ? "timeout" : "network-error",
      confidence: "high",
      targetProtocol: PROTOCOL_VERSION,
      supportedVersions: [],
      http: { status: null, contentType: null, location: null },
      signals: [timedOut
        ? `No complete response arrived within ${timeoutMs} ms.`
        : "The request failed before a complete response was received."],
      nextStep: "Check endpoint availability and retry; this is not protocol evidence.",
      fullConformance: "not-tested",
      bodyExcerpt: null
    }, options.token);
  } finally {
    clearTimeout(timer);
  }
}

export function exitCodeForVerdict(verdict) {
  if (verdict === "modern-discovery-ready") return 0;
  if (["modern-advertised-with-warnings", "legacy-era-signal", "modern-version-mismatch"].includes(verdict)) return 2;
  return 3;
}
