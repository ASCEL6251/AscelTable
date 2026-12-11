<p align="center">
  <img src="public/mark.svg" width="88" height="88" alt="AscelTable logo">
</p>

<h1 align="center">AscelTable</h1>

<p align="center">
  <b>Every table. In service.</b><br>
  Restaurant operations in sync: table QR ordering, waiter app, kitchen display, cashier desk and owner controls, on any device, even offline.
</p>

<p align="center">
  <img alt="Version 1.2.0" src="https://img.shields.io/badge/version-1.2.0-2f5d45">
  <img alt="Astro 7" src="https://img.shields.io/badge/Astro-7-1d3328?logo=astro&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-1d3328?logo=react&logoColor=white">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-1d3328?logo=cloudflare&logoColor=white">
  <img alt="PostgreSQL on InsForge" src="https://img.shields.io/badge/PostgreSQL-InsForge-1d3328?logo=postgresql&logoColor=white">
  <img alt="Clerk auth" src="https://img.shields.io/badge/Auth-Clerk-1d3328?logo=clerk&logoColor=white">
  <img alt="Upstash Redis" src="https://img.shields.io/badge/Redis-Upstash-1d3328?logo=redis&logoColor=white">
  <img alt="Offline first" src="https://img.shields.io/badge/offline-first-4e8a63">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-installable-4e8a63">
</p>

<p align="center">
  <a href="https://asceltable.com"><b>asceltable.com</b></a> ·
  <a href="https://asceltable.com/app/?demo">Live demo</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/images/landing.jpg" width="820" alt="AscelTable landing page with the 3D dining room">
</p>

---

## What it is

AscelTable runs the service side of a restaurant from one shared plan of the dining room.

- **Guests** scan the QR code on their table, browse the menu with photos, order, call a waiter or ask for the bill. They follow their order from the phone.
- **Waiters** see every table on a grid, a 2D plan or a 3D view, confirm guest orders, take orders themselves and send them to the kitchen.
- **The kitchen** gets tickets in New, Preparing and Ready lanes and marks dishes ready.
- **The cashier** (or the waiter, if the owner allows it) prints the bill in one of 18 designs and settles cash, UPI or card.
- **Owners and managers** set up the floor plan, menu, staff, devices, QR codes, tax and billing rules, and see the day's sales.

Every device keeps working without internet and syncs when it is back. Changes reach the other devices in about a second.

## Contents

1. [Architecture](#architecture)
2. [Setting up a restaurant](#1-setting-up-a-restaurant)
3. [Guest orders from the table QR](#2-guest-orders-from-the-table-qr)
4. [Kitchen display](#3-kitchen-display)
5. [Billing and payment](#4-billing-and-payment)
6. [Offline sync and live updates](#5-offline-sync-and-live-updates)
7. [Sign-in and security](#6-sign-in-and-security)
8. [Run locally](#run-locally)
9. [Deploy](#deploy)
10. [Project layout](#project-layout)

## Architecture

```mermaid
flowchart LR
  subgraph Devices["Devices: phones, tablets, desktops"]
    G["Guest phone<br/>table QR page"]
    S["Staff app (PWA)<br/>IndexedDB, works offline"]
  end

  subgraph CF["Cloudflare"]
    E["Edge: static pages,<br/>photos cache"]
    W["Worker API<br/>placed in Singapore"]
    DO["Durable Object<br/>one live hub per restaurant"]
    KV["KV"]
    R2["R2: dish photos"]
    RL["Rate limiters"]
  end

  CL["Clerk<br/>owner and manager sign-in"]
  UP["Upstash Redis<br/>Singapore: cache, counters"]
  DB[("InsForge PostgreSQL<br/>Singapore: RLS, app functions")]

  G -->|HTTPS| E
  S -->|HTTPS| E
  E --> W
  S <-->|WebSocket| DO
  W --> RL
  W -->|verify JWT| CL
  W --> UP
  W -.->|fallback| KV
  W --> R2
  W -->|RPC, API key| DB
  W -->|notify rev| DO
```

The browser never talks to the database. The Worker is the only client; it checks the origin, the rate limits, the sign-in and the role before it calls a database function. See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design.

## 1. Setting up a restaurant

```mermaid
flowchart LR
  A["Sign up<br/>(Clerk)"] --> B["Onboarding:<br/>name, currency, tax"]
  B --> C["Draw the floor plan<br/>tables, walls, kitchen"]
  C --> D["Build the menu<br/>categories, dishes, photos"]
  D --> E["Add staff<br/>PINs and logins"]
  E --> F["Pair devices<br/>floor, kitchen, cashier"]
  F --> G["Print table QR codes"]
  G --> H(["Open for service"])
```

<table>
  <tr>
    <td><img src="docs/images/floor-plan.jpg" alt="Floor plan editor"></td>
    <td><img src="docs/images/menu.jpg" alt="Menu editor"></td>
  </tr>
  <tr>
    <td align="center">Floor plan editor: the same plan drives the 2D, 3D and QR views</td>
    <td align="center">Menu editor: options, tax per dish, diet tags, photo upload or free library</td>
  </tr>
</table>

## 2. Guest orders from the table QR

```mermaid
sequenceDiagram
  autonumber
  participant Guest as Guest phone
  participant API as Worker API
  participant Waiter as Waiter app
  participant Kitchen as Kitchen display
  Guest->>API: Scan QR, load menu
  Guest->>API: Send order (or call waiter / ask for bill)
  API-->>Waiter: Live signal: new guest request
  Waiter->>API: Confirm and send to kitchen
  API-->>Kitchen: New ticket
  Kitchen->>API: Preparing, then Ready
  API-->>Waiter: Food is ready
  Waiter->>API: Served
  Guest->>API: Status check: Confirmed, Preparing, Ready, Served
```

<table>
  <tr>
    <td width="33%"><img src="docs/images/guest-menu.jpg" alt="Guest menu"></td>
    <td width="33%"><img src="docs/images/guest-cart.jpg" alt="Guest cart"></td>
    <td width="33%"><img src="docs/images/guest-tracking.jpg" alt="Guest order tracking"></td>
  </tr>
  <tr>
    <td align="center">Menu with photos, light or dark</td>
    <td align="center">Cart and review</td>
    <td align="center">Live order tracking</td>
  </tr>
</table>

<p align="center"><img src="docs/images/guest-request.jpg" width="820" alt="Guest request arriving on the waiter app"><br><sub>The request lands on the waiter's table screen. Nothing reaches the kitchen until a waiter confirms it.</sub></p>

## 3. Kitchen display

```mermaid
flowchart LR
  K1["Waiter sends a KOT"] --> N["New"]
  N -->|"Start"| P["Preparing"]
  P -->|"Tick each dish"| R["Ready"]
  R -->|"Floor is notified"| S["Served"]
  N -.->|"Sold out"| X["Dish marked unavailable<br/>on every device"]
```

<p align="center"><img src="docs/images/kitchen.jpg" width="820" alt="Kitchen display with New, Preparing and Ready lanes"></p>

## 4. Billing and payment

The owner chooses who prints the bill and who takes the money. **Settings → Billing & tax** has four ready-made flows:

```mermaid
flowchart TD
  Q{"Who handles the bill?"}
  Q -->|"Waiters bill and collect"| A["Waiter prints bill<br/>takes payment, closes table"]
  Q -->|"Waiters bill, you collect"| B["Waiter prints bill<br/>owner or manager takes payment"]
  Q -->|"Separate cashier"| C["Waiter asks for bill<br/>cashier prints, collects, closes"]
  Q -->|"Waiters bill, cashier collects"| D["Waiter prints bill<br/>cashier collects"]
  A & B & C & D --> T["Bill design: 3 thermal (58/80 mm)<br/>+ 15 full page (A4/A5)"]
  T --> G{"GST on?"}
  G -->|"Yes"| G1["Tax lines, GSTIN,<br/>CGST + SGST split,<br/>inclusive or exclusive prices"]
  G -->|"No"| G2["Plain bill, no tax lines"]
  G1 & G2 --> P["Print, auto-print or reprint<br/>settle cash, UPI or card"]
```

<table>
  <tr>
    <td><img src="docs/images/cashier.jpg" alt="Cashier desk"></td>
    <td><img src="docs/images/bill.jpg" alt="Generate bill with a design picker"></td>
  </tr>
  <tr>
    <td align="center">Cashier desk: bills waiting for payment and today's collection</td>
    <td align="center">Generate bill: pick a design, add a discount, print</td>
  </tr>
  <tr>
    <td><img src="docs/images/billing-settings.jpg" alt="Billing settings"></td>
    <td><img src="docs/images/bill-designs.jpg" alt="Bill design gallery"></td>
  </tr>
  <tr>
    <td align="center">Who handles the bill, and GST on or off</td>
    <td align="center">Default design for the restaurant</td>
  </tr>
</table>

## 5. Offline sync and live updates

```mermaid
sequenceDiagram
  autonumber
  participant A as Device A (waiter)
  participant IDB as IndexedDB on A
  participant API as Worker API
  participant DB as PostgreSQL
  participant Hub as Restaurant hub (Durable Object)
  participant B as Device B (kitchen)
  A->>IDB: Save change at once (works offline)
  A->>API: Push queued ops (idempotent op ids)
  API->>API: Validate shape, check role and permissions
  API->>DB: app_apply_ops (customer fields encrypted)
  API->>Hub: notify(rev)
  Hub-->>B: WebSocket: "something changed"
  B->>API: Pull changes since its cursor
  API-->>B: Rows (customer fields decrypted)
```

<table>
  <tr>
    <td><img src="docs/images/tables.jpg" alt="Tables grid"></td>
    <td><img src="docs/images/floor-3d.jpg" alt="3D floor view"></td>
  </tr>
  <tr>
    <td align="center">Tables: every device shows the same state</td>
    <td align="center">The same floor in 3D</td>
  </tr>
</table>

## 6. Sign-in and security

```mermaid
flowchart LR
  R["Request"] --> L1["Per-IP limits<br/>150 per 10 s, 2000 per min"]
  L1 --> O["Origin check"]
  O --> L2["Route limits<br/>guest, sign-in, PIN, uploads"]
  L2 --> AU{"Who is it?"}
  AU -->|"Owner / manager"| C["Clerk JWT<br/>(JWKS, issuer, azp)"]
  AU -->|"Paired device"| D["Device token<br/>(HMAC-hashed)"]
  AU -->|"Staff on a device"| S["PIN or password<br/>then signed staff session"]
  AU -->|"Guest"| G["Table QR code"]
  C & D & S & G --> V["Zod validation<br/>size limits"]
  V --> P["Role permissions"]
  P --> EN["AES-256-GCM for<br/>customer name and phone"]
  EN --> DB[("PostgreSQL<br/>RLS on, client roles revoked")]
```

<p align="center"><img src="docs/images/sign-in.jpg" width="820" alt="Sign-in page"></p>

- **Owners and managers** sign in with Clerk: email code and password, breached-password check.
- **Staff** use a restaurant or staff login on a shared device, then a 4–6 digit PIN to switch users. Passwords use PBKDF2 over a server-side pepper; PINs are keyed hashes. Wrong attempts lock the login.
- **Devices** are paired with a one-time code and hold a random token that the database only stores as a keyed hash.
- **Guest data**: customer names and phone numbers are encrypted in the Worker before they reach the database.
- **Rate limits** on every route, logged with a hashed IP when they trip.
- **Headers**: strict CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, same-origin resource policy on the API.

## Run locally

Requires Node.js 22.23.4 or later.

```sh
npm ci
npm run dev
```

Open [localhost:4321](http://localhost:4321). **Try the live demo** opens a Juniper House workspace with a floor plan, menu and running orders, stored only in your browser. To follow one order across screens, open `/app/?demo&link` in one tab and `/t/demo?demo&table=T3` in another: the guest page talks to the demo app.

To run the real Worker (API, rate limits, Durable Object) against your own services:

1. Copy `.env.example` to `.dev.vars` and fill in the values.
2. `npm run build && npm start`

Checks:

```sh
npm run typecheck
npm run check
```

## Deploy

```sh
npm run deploy   # astro build && wrangler deploy
```

- Cloudflare bindings are in [`wrangler.jsonc`](wrangler.jsonc): KV `CACHE`, R2 `PHOTOS`, Durable Object `HUB`, rate limiters `RL_*`, a daily housekeeping cron, and Singapore placement.
- Secrets, set with `wrangler secret put`: `INSFORGE_API_KEY`, `DEVICE_TOKEN_PEPPER`, `CUSTOMER_DATA_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
- Database changes live in [`migrations/`](migrations) and run against the InsForge project in order.
- Clerk DNS and production keys: [docs/DEPLOY.md](docs/DEPLOY.md).

> Back up `CUSTOMER_DATA_KEY` somewhere safe. Without it, encrypted customer names and phones cannot be read.

## Project layout

```
src/
  pages/            Astro routes: landing, legal pages, /app, /t/<code>, sign-in
  components/app/   Staff app (React): floor, orders, kitchen, cashier, bills, menu, staff, settings
  components/guest/ Guest QR menu
  client/           Browser side: IndexedDB store, sync engine, API client, demo data
  server/           Worker API: routes, auth, permissions, field encryption, cache, live hub
  lib/              Shared: types, settings, billing maths, bill templates, QR, dish photos
  worker.ts         Worker entry: security headers, photos, SPA shells, API
migrations/         PostgreSQL schema and app functions (InsForge)
public/             Logo, icons, dish photos, landing media
docs/               Deploy notes, PRD, testing fixtures, README images
```

---

<p align="center"><sub>AscelTable by <a href="https://ascelstack.com">Ascelstack</a></sub></p>
