# MCP 2026 Upgrade Sprint

Ship MCP `2026-07-28` without abandoning existing clients.

This repository contains two things:

1. **A free, read-only readiness probe** that sends one correctly formed `server/discover` request.
2. **A fixed-scope migration service** that delivers a dual-era implementation, a reviewable pull request, and official conformance-suite evidence.

The probe does not call tools, mutate server state, follow redirects, or claim full conformance. It is a precise first check—not a badge or security certification.

## Run the free probe

Requires Node.js 20 or newer.

```bash
git clone https://github.com/MysticDakra/mcp-2026-upgrade-sprint.git
cd mcp-2026-upgrade-sprint
npm test
node bin/mcp-readiness.js https://your-server.example/mcp --pretty
```

Machine-readable output is the default:

```bash
node bin/mcp-readiness.js https://your-server.example/mcp > readiness.json
```

For an authenticated staging endpoint, read the token without displaying it or putting its value in the command line:

```bash
printf 'Bearer token: ' >&2
IFS= read -r -s MCP_READINESS_TOKEN
printf '\n' >&2
export MCP_READINESS_TOKEN
node bin/mcp-readiness.js https://staging.example/mcp --token-env MCP_READINESS_TOKEN
unset MCP_READINESS_TOKEN
```

The tool reports only the endpoint origin—not its path, query, or fragment—omits raw response bodies and redirect targets, and applies exact-token redaction to the final report. It never intentionally prints the supplied token, even if an untrusted endpoint echoes it.

### Exit codes

| Code | Meaning |
|---:|---|
| `0` | The server returned a structurally complete discovery result advertising `2026-07-28`. |
| `2` | A migration signal or modern-response warning was found. |
| `3` | The result is indeterminate, including auth, availability, endpoint, and network failures. |
| `64` | The command input is invalid. |

## What changed in MCP 2026

The `2026-07-28` revision introduced a stateless protocol era. Among other changes, it:

- removes the `initialize` / `notifications/initialized` handshake from the modern path;
- removes protocol sessions and `Mcp-Session-Id` from modern Streamable HTTP;
- adds per-request protocol and capability metadata;
- requires standard routing headers for HTTP;
- adds `server/discover` for version and capability discovery;
- changes server-to-client interaction to multi-round-trip results; and
- replaces the standalone GET notification stream with `subscriptions/listen`.

Older clients and servers can continue using the legacy era. The migration goal is dual-era compatibility, not a forced cutover.

Primary references:

- [Official 2026-07-28 release](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/blog/content/posts/2026-07-28-spec-ga/index.md)
- [Official revision changelog](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx)
- [Official `server/discover` specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/server/discover.mdx)
- [Official Streamable HTTP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/transports/streamable-http.mdx)
- [TypeScript SDK 2026 support guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/support-2026-07-28.md)
- [Official MCP conformance project](https://github.com/modelcontextprotocol/conformance)

## Planned fixed-scope migration service

**Current status: public compatibility-check waitlist only. Paid private work is not accepted until this repository names and tests a private handoff plus invoice/deposit route. Do not send repository access, credentials, private source, or payment.**

The founding sprint is **$1,500 USD** for one qualifying remote TypeScript or Python server:

- up to 15 tools;
- one existing authentication flow;
- a passing baseline build;
- dual-era `2025-11-25` and `2026-07-28` behavior;
- official conformance scenarios applicable to the server;
- a legacy-client smoke test;
- CI integration, compatibility matrix, and rollback notes; and
- one retest within 14 days.

The target is a merge-ready PR within 72 hours after access and baseline qualification. Complex auth redesigns, custom transports, broken baseline builds, and session-dependent application redesigns are separately scoped before payment.

[Request a free compatibility check](https://github.com/MysticDakra/mcp-2026-upgrade-sprint/issues/new?template=upgrade-request.yml). This is a redacted public qualification/waitlist request, not an order. Do not post credentials, private source, customer data, vulnerability details, or payment information. Private-repository requests remain waitlisted until a private handoff and payment route are configured here.

See [SERVICE_SCOPE.md](SERVICE_SCOPE.md) for acceptance criteria, [METHODOLOGY.md](METHODOLOGY.md) for the evidence model, and [FULFILLMENT_SOP.md](FULFILLMENT_SOP.md) for private-source and execution controls.

## Development

```bash
npm test
npm run check
```

The test suite covers request-contract metadata, JSON and SSE responses, modern and legacy signals, auth and availability ambiguity, redirect behavior, credential redaction, the real HTTP seam, and the critical landing-page journey.

## Independence and limits

This is an independent service and is not affiliated with, endorsed by, or a certification program of Anthropic or the Model Context Protocol maintainers. Passing the readiness probe is not full protocol conformance. Passing applicable official scenarios is evidence from a particular code revision and test environment, not a security guarantee.

The probe source is MIT licensed. Commercial migration work is governed by the written scope agreed for that project.
