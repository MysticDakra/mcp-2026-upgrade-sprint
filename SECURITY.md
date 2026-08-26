# Security policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability, credential, private endpoint, or customer finding. Use GitHub's private vulnerability reporting for this repository when available.

## Probe safety

The probe:

- issues one non-mutating `server/discover` request;
- never calls or lists tools;
- never follows redirects;
- refuses URL userinfo credentials and records only the endpoint origin, never its path, query, or fragment;
- refuses remote cleartext HTTP unless explicitly overridden;
- refuses to send bearer credentials over non-loopback cleartext HTTP even when cleartext probing is explicitly enabled;
- limits response size and request duration; and
- removes query strings and exact supplied tokens from its output;
- omits raw response bodies and redirect targets; and
- records only a validated media type rather than arbitrary response-header text.

Only probe endpoints you own or are authorized to test. Even a read-only request may appear in server logs or consume rate limits.
