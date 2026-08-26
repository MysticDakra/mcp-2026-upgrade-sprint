# MCP 2026 Upgrade Sprint — service scope

## Outcome

A reviewable pull request that adds MCP `2026-07-28` support while preserving the agreed legacy-client path, with reproducible test evidence attached.

## Founding scope

**Waitlist status:** these are planned commercial terms, not a currently payable order path. No access or payment is accepted until a private handoff and invoice/deposit route are explicitly configured and tested in the public repository.

- Price: **$1,500 USD** for a qualifying server.
- Reservation: 50% after written scope confirmation; balance after the evidence bundle is available for review.
- Delivery target: 72 hours after repository access, staging access where applicable, and a passing baseline build.
- Codebase: one remote TypeScript or Python MCP server.
- Size: up to 15 tools and one existing authentication flow.
- Included follow-up: one retest within 14 calendar days.

No payment is requested until the compatibility check confirms that the repository fits this scope **and** the repository publishes an operative private handoff and payment route.

## Included work

1. Record the dependency lock, baseline tests, transport, protocol versions, auth pattern, and session assumptions.
2. Add an explicit modern serving path for `2026-07-28`.
3. Preserve the agreed `2025-11-25` client path and test it separately.
4. Migrate per-request metadata, routing headers, discovery, result shapes, and relevant state handling.
5. Migrate applicable server-initiated interactions or subscriptions when the server uses them.
6. Run repository tests, applicable official conformance scenarios, negative auth/error cases, and representative non-destructive tool calls in an authorized test environment.
7. Add repeatable CI checks where the repository's CI supports them.
8. Deliver a pull request, evidence bundle, compatibility matrix, deployment steps, and rollback instructions.

## Acceptance criteria

The sprint is complete when all agreed checks are reproducibly true on the delivered commit:

- applicable official `2026-07-28` server scenarios pass;
- the repository's pre-existing tests remain green, except failures documented and accepted at baseline;
- the agreed legacy-client smoke test passes;
- no credentials appear in source, logs, reports, or pull-request text;
- the compatibility matrix names every excluded or inapplicable scenario; and
- the client can review the complete change as a pull request before merging.

If an included acceptance criterion still fails after the included rework, the reservation payment is refunded. This does not cover failures caused by undisclosed dependencies, changed requirements, third-party outages, or a baseline that was not reproducible.

## Scoped separately

- custom or proprietary transports;
- more than 15 tools;
- authentication redesign, identity-provider migration, or new compliance requirements;
- application state that cannot be separated from legacy protocol sessions;
- production-only testing;
- unrelated feature work, security remediation, or deployment-platform migration; and
- client applications that must also be migrated.

Scope exceptions are quoted before work begins. They do not silently become change requests.

## Access and safety

- Use a customer-controlled collaborator account or short-lived credential with minimum permissions.
- Keep secrets in the customer's secret manager or CI, never in an issue or chat transcript.
- Use staging or local fixtures for tool calls unless the customer gives written authorization for a named production-safe call.
- The customer controls merge and deployment approval.
- Access and local private artifacts are removed immediately after the retest, or on day 14 after delivery if no retest is requested—whichever comes first.

Private repository handling, archive inspection, script review, sandboxing, network denial, test-credential use, evidence redaction, and deletion follow [FULFILLMENT_SOP.md](FULFILLMENT_SOP.md).
