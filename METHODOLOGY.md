# Evidence methodology

The service separates four claims that are often blurred together.

| Layer | Question | Evidence |
|---|---|---|
| Endpoint | Is the published URL reachable? | HTTP status and content type. |
| Discovery | Does one valid modern `server/discover` exchange work? | This repository's read-only probe. |
| Protocol | Does the implementation satisfy applicable MCP behavior? | The official MCP conformance suite plus explicit exclusions. |
| Product | Do representative client journeys still work? | Repository tests, legacy smoke tests, and authorized representative calls. |

A success at one layer does not imply success at the next.

## Readiness probe contract

The probe sends exactly one JSON-RPC request:

```http
POST /mcp
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: server/discover
```

```json
{
  "jsonrpc": "2.0",
  "id": "generated-id",
  "method": "server/discover",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {
        "name": "mcp-2026-readiness",
        "version": "0.1.2"
      },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

It intentionally does not send `tools/list`, `tools/call`, `resources/read`, `prompts/get`, initialization notifications, or session termination requests.

## Interpretation rules

- A complete discovery result that advertises `2026-07-28` is **discovery-ready** only when the response media type is `application/json` or `text/event-stream`, `capabilities` is an object, and the required `ttlMs` and `cacheScope` fields are valid; it is still not fully conformant.
- Structured modern errors are distinguished from legacy-era signals.
- `401`, `403`, `404` HTML, `5xx`, timeouts, and network errors are operational or authorization findings, not migration proof.
- Generic validation errors are indeterminate. They are never turned into sales claims.
- Endpoint paths, query strings, and bearer credentials are excluded from reports, including when an untrusted endpoint echoes the supplied token. Reports identify only the endpoint origin.
- Redirects are reported but not followed. Redirect targets and raw response bodies are omitted because an endpoint can place credentials in either surface.

## Delivery evidence bundle

Each client bundle should contain:

- repository and commit identifiers;
- runtime and locked dependency versions;
- test timestamps and exact commands;
- protocol/client compatibility matrix;
- official scenario identifiers with pass, fail, or inapplicable status and justification;
- redacted logs sufficient to reproduce failures;
- before/after `tools/list` context size;
- representative tool-contract and negative-path results; and
- rollout and rollback steps.

The client receives evidence, not an unsupported “certified” badge.
