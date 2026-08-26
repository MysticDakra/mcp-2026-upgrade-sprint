# Security policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability, credential, private endpoint, or customer finding. Use GitHub's private vulnerability reporting for this repository when available.

## Probe safety

The probe:

- issues one non-mutating `server/discover` request;
- never calls or lists tools;
- never follows redirects;
- refuses credentials embedded in a URL;
- refuses remote cleartext HTTP unless explicitly overridden;
- limits response size and request duration; and
- removes query strings and exact supplied tokens from its output;
- omits raw response bodies and redirect targets; and
- records only a validated media type rather than arbitrary response-header text.

Only probe endpoints you own or are authorized to test. Even a read-only request may appear in server logs or consume rate limits.
