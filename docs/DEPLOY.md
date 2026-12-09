# Production deploy notes

## Clerk production (asceltable.com) — app_3NF37z8DlrR0CxYw8gcrVIkpXTK, instance ins_3NFAXswk0QxpcERLtbkA3Yvudfm

Add in Cloudflare DNS for asceltable.com. All CNAMEs must be **DNS only (grey cloud)**, not proxied.

| Type  | Name               | Target                              |
|-------|--------------------|-------------------------------------|
| CNAME | clerk              | frontend-api.clerk.services         |
| CNAME | accounts           | accounts.clerk.services             |
| CNAME | clkmail            | mail.vxb6xfffy79p.clerk.services    |
| CNAME | clk._domainkey     | dkim1.vxb6xfffy79p.clerk.services   |
| CNAME | clk2._domainkey    | dkim2.vxb6xfffy79p.clerk.services   |
| TXT   | _dmarc             | v=DMARC1; p=none;                   |

Public keys (safe to commit): `pk_live_Y2xlcmsuYXNjZWx0YWJsZS5jb20k`, Frontend API `https://clerk.asceltable.com`.
They are in `wrangler.jsonc` (server) and `.env.production` (client build). Local dev keeps the test instance
via `.dev.vars` and the defaults in `src/lib/config.ts`. The app verifies sessions with Clerk's public JWKS,
so no Clerk secret key is needed on the Worker.

Production sign-in: email code + password (min 10 chars, breached-password check), disposable emails blocked,
lockout after 10 failed attempts. Google sign-in is off until Google OAuth credentials are added in Clerk.
