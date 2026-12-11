# AscelTable architecture

Version 1.2.0. This document describes how the system is built and why. For a tour of the product, see the [README](README.md).

## Overview

```mermaid
flowchart TB
  subgraph Browser
    L["Landing and legal pages<br/>(static Astro)"]
    APP["Staff app /app<br/>React islands, PWA"]
    IDB[("IndexedDB<br/>local copy of the restaurant")]
    GU["Guest page /t/code"]
    APP <--> IDB
  end

  subgraph Cloudflare
    EDGE["Edge: static assets,<br/>photo cache"]
    W["Worker (src/worker.ts)<br/>placement: aws:ap-southeast-1"]
    HUB["RestaurantHub<br/>Durable Object, WebSockets"]
    KV["KV: cache fallback"]
    R2["R2: dish photos"]
    RL["Rate limit bindings"]
  end

  CLERK["Clerk<br/>JWKS"]
  REDIS["Upstash Redis<br/>Singapore"]
  PG[("InsForge PostgreSQL<br/>Singapore")]

  L --> EDGE
  APP --> EDGE --> W
  GU --> EDGE
  APP <-->|"wss /api/v1/live"| HUB
  W --> RL
  W --> CLERK
  W --> REDIS
  W -.-> KV
  W --> R2
  W -->|"database functions"| PG
  W -->|"notify"| HUB
```

| Layer | Technology | Role |
|---|---|---|
| Pages | Astro 7, `@astrojs/cloudflare` | Static landing, legal pages and the app and guest shells |
| UI | React 19, Tailwind 4, lucide | Staff app and guest menu as islands |
| Floor | Konva (2D editor), three.js (3D view) | One JSON floor plan per area drives both views |
| Local data | IndexedDB (`idb`) | Full working copy of the restaurant on each device |
| API | Cloudflare Worker, zod, jose | Auth, validation, permissions, encryption, sync |
| Live updates | Durable Object per restaurant | Hibernating WebSockets that only carry "rev changed" signals |
| Database | PostgreSQL on InsForge | Tables with RLS, `security definer` app functions |
| Cache, counters | Upstash Redis, KV fallback | Session, device and settings cache, hourly abuse counters |
| Files | R2 | Owner-uploaded dish photos, served from `/photos/*` |
| Identity | Clerk | Owners and managers |

## Request path

Every API call goes through `handleApi` in `src/server/api.ts`:

1. **CORS and origin.** Browsers must come from an allowed origin; others get `403 bad_origin`.
2. **Rate limits per IP.** A 10-second burst cap (`RL_BURST`, 150) and a per-minute ceiling (`RL_IP`, 2000). Guest routes also have their own per-IP budget (`RL_PUBLIC`, 600/min).
3. **Route match.** Path parameters are checked (restaurant ids must be UUIDs).
4. **Identity.** One of: Clerk session JWT, paired device token, device plus staff session token, or a guest QR code.
5. **Per-identity limits.** `RL_API` per user or device (900/min); `RL_AUTH` (12/min) on sign-in, pairing, PIN, uploads, guest orders and guessed QR codes; hourly counters in Redis for sign-in and pairing.
6. **Body.** JSON only, size-capped per route, parsed with zod.
7. **Permissions.** `authorize()` in `src/server/authorize.ts` decides per row and per role.
8. **Database.** `rpc()` calls a database function with the project key, with a 15-second timeout.

Refusals with status 429 or `bad_origin` are logged as JSON with a keyed hash of the IP, never the IP itself. Redis failures are logged as `redis_fallback` and served from KV instead.

## Identity and roles

| Who | How they sign in | What the server trusts |
|---|---|---|
| Owner, manager | Clerk (email code + password) | RS256 JWT checked against Clerk's JWKS: issuer, expiry, `azp` |
| Restaurant or staff login | Email + password on the Restaurant & staff tab | PBKDF2-SHA256 over an HMAC with `DEVICE_TOKEN_PEPPER`; constant work for unknown emails; lockout after repeated failures |
| Staff on a shared device | 4–6 digit PIN | Keyed hash of the PIN; server issues a signed staff token bound to restaurant, device and staff, 16 hours (30 days on a personal device) |
| Device | One-time pairing code | Random `atd_` token; the database keeps only its HMAC |
| Guest | Table QR code | Code must be active; requests are rate-limited per IP and per table |

Roles are `owner`, `manager`, `waiter`, `kitchen` and `cashier`. Owners can change what managers may do (menu, floor, staff) and what each staff role may do (take orders, send KOTs, void, discount, generate or settle bills, reprint, mark dishes sold out). The same rules run in the browser (to hide buttons) and in the Worker (to refuse the change).

## Data model

PostgreSQL tables, all with row-level security on and all privileges revoked from `anon` and `authenticated`:

- `restaurants` (settings JSON, plan, status), `members`, `devices`, `pairing_codes`
- `staff`, `staff_logins`, `staff_pins`
- `areas`, `fixtures` (the floor plan), `categories`, `items`
- `orders`, `order_items`, `kots`, `bills`
- `guest_requests`, `qr_codes`, `qr_scan_days`
- `audit_log`, `platform_events`, `applied_ops`, `subscriptions`, `subscription_payments`

Every row carries a `rev` from one global sequence. A device pulls "everything for my restaurant with `rev` greater than my cursor".

Orders and bills keep line names, prices and tax rates as they were when ordered, so later menu edits never change history. Bill numbers use a per-device series (for example `D-12`) so offline devices never collide.

## Offline-first sync

```mermaid
sequenceDiagram
  participant UI as Staff app
  participant Q as Outbox (IndexedDB)
  participant API as Worker
  participant PG as PostgreSQL
  participant H as RestaurantHub
  UI->>Q: write row + op (instant, offline ok)
  Q->>API: POST /sync/push (up to 200 ops)
  API->>API: validateRow, authorize, seal customer fields
  API->>PG: app_apply_ops (idempotent by op_id)
  API-->>Q: acked / rejected
  API->>H: notify(rev)
  H-->>UI: other devices: {t: "rev"}
  UI->>API: GET /sync/pull?since=cursor
  API->>PG: app_pull
  API-->>UI: rows, opened customer fields
```

- Writes land in IndexedDB first, so the app never waits for the network.
- Pushes are idempotent: `applied_ops` records each `op_id`, so a retry after a dropped connection cannot double an order.
- Rejected ops (for example a waiter trying to void without permission) are rolled back on the device by re-reading the authoritative rows through `/sync/rows`.
- The WebSocket carries no business data, only "something changed". Devices then pull through the normal authorised endpoint. If the socket is down, devices poll every 20 seconds, and always every 2 minutes.

## Guest ordering

`/t/<code>` serves a static shell. The page calls:

- `GET /guest/<code>/menu`: the active menu, cached for 30 seconds per code;
- `POST /guest/<code>/requests`: an order, a waiter call or a bill request, with a client-generated id so a double tap is one request;
- `GET /guest/<code>/status`: the state of this phone's requests. The page asks every 5 s while staff have not answered, every 15 s while the kitchen cooks, pauses in the background and stops when nothing can change.

A guest order is a request, not an order: staff confirm it before anything reaches the kitchen.

## Billing

`computeBill` in `src/lib/billing.ts` does the maths once for every screen and every printed design: line totals, discount, service charge, tax per rate (or none when GST is off), inclusive or exclusive prices, an optional CGST/SGST split and round-off.

`src/lib/bill-templates.ts` renders a bill into a full HTML document for printing: 3 thermal designs (58 mm and 80 mm) and 15 full-page designs (A4 and A5), including a GST tax invoice with amount in words. Printing uses a hidden iframe, so it works with any printer the browser can see.

The billing flow (who generates, who settles, whether there is a cashier desk) comes from the restaurant settings and is enforced by `authorize()`.

## Encryption and secrets

| What | How |
|---|---|
| Traffic | HTTPS only, HSTS with subdomains |
| Customer name and phone on orders and bills | AES-256-GCM in the Worker (`src/server/fieldcrypt.ts`), key `CUSTOMER_DATA_KEY`. The restaurant id and field name are bound as associated data. Stored as `enc1:…`. |
| Device tokens, staff session MACs, PINs | HMAC-SHA256 with `DEVICE_TOKEN_PEPPER` |
| Staff passwords | PBKDF2-SHA256 (salted) over a peppered HMAC |
| Database access | Only the Worker, with the project API key; client roles have no table or function access, including the `http` extension |
| Photos | Only `<restaurant uuid>/<uuid>.webp|jpg` keys are served, with `default-src 'none'; sandbox` |

## Performance

- The Worker runs in Singapore next to the database (`placement.region`). From Cloudflare's Mumbai edge the direct route dropped packets; placed in Singapore a database call takes about 15–250 ms instead of 0.1–5 s.
- Redis is in the same region. Hot reads (device auth, memberships, restaurant settings, guest menus) are cached for 30–60 seconds.
- Static pages, fonts and dish photos are served and cached at the edge nearest the user. Uploaded photos are immutable and cached for a year.
- The 3D view and the floor editor are loaded only when opened.

## Operations

- **Deploy:** `npm run deploy`.
- **Logs:** Workers Logs (observability on). Search for `rate_limited`, `bad_origin`, `redis_fallback`, `rpc failed`, `api error`.
- **Housekeeping:** a daily cron (03:23 UTC) prunes idempotency keys, expired pairing codes and old info events.
- **Migrations:** SQL files in `migrations/`, applied in order to the InsForge project.
