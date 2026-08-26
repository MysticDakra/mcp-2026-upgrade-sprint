# Private migration fulfillment SOP

This controls paid work after written qualification. Public compatibility checks remain one read-only `server/discover` request and never require credentials or private source.

## 1. Authorize and pin scope

- Record the customer authorization, repository, exact commit, staging endpoint, allowed calls, existing auth flow, baseline commands, and written exclusions.
- Never accept credentials, private source, customer data, or vulnerability details in a public GitHub issue.
- Use temporary, least-privilege test credentials through a private customer-approved channel. Do not request production keys.
- Refuse production exploitation, custody, unbounded tool calls, or a repository whose ownership is unclear.

## 2. Isolate the source

- Use a fresh disposable VM or container and a per-customer encrypted working directory.
- Clone without recursive submodules, Git LFS smudge, hooks, or credential helpers. Pin and record the reviewed commit before checkout.
- For an archive, list entries before extraction and reject absolute/drive/UNC paths, `..` traversal, symlinks, hard links, special devices, encrypted entries, duplicate overwrite paths, or decompression beyond agreed caps.
- Never mix source, credentials, caches, or logs between customers.

## 3. Inspect before execution

- Review manifests, lockfiles, package-manager configuration, lifecycle hooks, build/test scripts, Dockerfiles, workflows, fixtures, and generated-code steps before running them.
- Install from the lockfile with lifecycle scripts disabled initially (for example, `npm ci --ignore-scripts`). Enable only an inspected script that the agreed baseline requires.
- Use a separate dependency-fetch stage with only required package registries allowlisted. Deny outbound network by default during builds, tests, conformance, and tool-path checks.
- Do not run repository setup commands that mutate external infrastructure, create cloud resources, publish packages, deploy, seed production data, or contact third parties.

## 4. Establish the baseline

- Reproduce the documented build/tests before code changes and distinguish pre-existing failures.
- Run the read-only discovery probe against an authorized public or staging endpoint.
- Use synthetic inputs, test-mode accounts, and customer-approved representative tool paths only. Never list or call tools outside the written product-test scope.
- Redact source, tokens, URLs, response bodies, and customer data from retained logs.

## 5. Implement dual-era behavior

- Preserve the agreed 2025-era path while adding explicit `2026-07-28` support.
- Keep protocol codecs and transport behavior isolated by era; do not silently rewrite product semantics.
- Add focused negative-path tests for auth, request metadata, routing headers, request IDs, state assumptions, timeouts, and unsupported-version behavior.
- Keep changes on a reviewable branch; the customer controls merge and deployment.

## 6. Verify and deliver

- Run repository checks, applicable official conformance scenarios, and the agreed legacy-client smoke test in the isolated environment.
- Produce commit identifiers, dependency/runtime versions, exact commands, scenario results, compatibility matrix, exclusions, deployment notes, and rollback steps.
- Inspect all artifacts for credentials and private data before private delivery.
- Do not call the result official certification or guarantee availability, security, revenue, or compatibility outside the tested matrix.

## 7. Retest and delete

- One retest covers the delivered patch within 14 days; new product behavior is new scope.
- Delete local source copies, temporary credentials, private logs, and derived artifacts immediately after the retest, or on day 14 after delivery if no retest is requested—whichever comes first.
- Retain only the written commercial record and non-sensitive aggregate metrics required for the service. The customer and Git host control their own copies and history.
