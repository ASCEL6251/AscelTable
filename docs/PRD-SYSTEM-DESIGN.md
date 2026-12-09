# Ascelstack Table PRD ও সিস্টেম ডিজাইন

**প্রথম ড্রাফট · ৮ ডিসেম্বর ২০২৬**

## ১. প্রোডাক্টের উদ্দেশ্য

Ascelstack Table রেস্তোরাঁর মালিক, ওয়েটার ও কিচেন টিমকে একই অর্ডার প্রবাহে কাজ করতে দেয়। মালিক ফ্লোর প্ল্যান, টেবিল ও মেনু সাজাবেন। অতিথি টেবিলের QR স্ক্যান করে মেনু দেখবেন, অর্ডার দেবেন, স্ট্যাটাস জানবেন এবং প্রয়োজনে ওয়েটার ডাকবেন। স্টাফ একই টিকিট গ্রহণ, প্রস্তুত ও পরিবেশন করবে। প্রথম রিলিজের উদ্দেশ্য বাস্তব রেস্তোরাঁয় সম্পূর্ণ সার্ভিস চালানো, টেবিল বা রেস্তোরাঁর মধ্যে তথ্য ফাঁস ঠেকানো এবং ব্যবহার বাড়লে একই ডেটা মডেল রেখে স্কেল করা।

**লঞ্চ সিদ্ধান্ত।** নিজস্ব ডোমেইনে Cloudflare Workers-এ বর্তমান Astro ও React অ্যাপ, Neon PostgreSQL-এ মূল ডেটা, আর Cloudflare Durable Objects-এ লাইভ আপডেট। ডোমেইন বাদে **$0/month অবকাঠামো খরচ** নিয়ন্ত্রিত পাইলটের লক্ষ্য। পাইলটের জন্য প্রথমে ৩টি রেস্তোরাঁ, মাপা ব্যবহার অনুযায়ী সর্বোচ্চ প্রায় ১০টি, এবং ১,০০০–২,০০০ মোট ব্যবহারকারীর লক্ষ্য ধরা হয়েছে। এখানে মোট ব্যবহারকারী বলতে পাইলট চলাকালীন স্বতন্ত্র স্টাফ অ্যাকাউন্ট ও অতিথি ব্রাউজারের আনুমানিক যোগফল বোঝানো হয়েছে। অতিথির অ্যাকাউন্ট লাগবে না। ১,০০০–২,০০০ একসঙ্গে সক্রিয় হলে নতুন ক্ষমতার হিসাব ও লোড টেস্ট লাগবে।

ব্যবসায়িক সাফল্যের প্রাথমিক সূচক হলো অন্তত ৩টি পাইলট রেস্তোরাঁতে QR থেকে Served পর্যন্ত পূর্ণ শিফট, আমন্ত্রিত রেস্তোরাঁর অন্তত ৮০% একটি টেবিল ও মেনু প্রকাশ করে প্রথম টিকিট সম্পন্ন করা, এবং কোনো ডুপ্লিকেট টিকিট বা tenant isolation incident ছাড়া সাত দিনের সার্ভিস। অতিথির পরিচয় ধরে রাখার বদলে aggregate menu opens, checkout outcomes ও completed tickets মাপতে হবে।

## ২. বর্তমান কোডবেস এবং লঞ্চের ব্যবধান

| অংশ | বর্তমান আচরণ | লঞ্চের কাজ |
| --- | --- | --- |
| Runtime ও ডেটাবেস | Astro Node standalone SSR। `pg` দিয়ে PostgreSQL এবং লোকালে PGlite। প্রথম DB ব্যবহারে schema চালায়। | Cloudflare adapter ও Worker bindings দিয়ে deployed preview। PGlite লোকাল entry point-এ সীমাবদ্ধ। আলাদা versioned migrations ও runtime DB role। [Astro config](../astro.config.mjs) · [DB adapter](../src/server/db.ts) |
| অ্যাকাউন্ট ও টিম | Email/password, synchronous scrypt, hashed session token, একবার ব্যবহারযোগ্য staff invite। | পাইলটে managed identity ও যাচাইকৃত email, session revocation, recovery এবং owner MFA। বর্তমান লগইন থেকে স্থানান্তরের নিয়ম §৬-এ। [Security module](../src/server/security.ts) · [API](../src/pages/api/%5B...path%5D.ts) |
| অপারেশন | Owner সব চালাতে পারেন। Waiter নির্ধারিত টেবিলে কাজ করেন। Kitchen টিকিট প্রস্তুত করে। Floor plan version ও order transaction আছে। | Tenant rules DB স্তরেও প্রয়োগ, state machine ও retry পরীক্ষা, audit log, history pagination এবং অনিষ্পন্ন ভুল টিকিটের নীতি। [Orders](../src/server/orders.ts) · [Schema](../db/schema.sql) |
| QR ও অতিথি | টেবিলের opaque token, signed guest cookie, visit cookie, server-side pricing, per-visit throttling। | Printed QR ও order permission আলাদা করা, short-lived visit credential, retry scope স্থিতিশীল করা, URL ও log redaction। [Guest menu route](../src/pages/menu/%5Bqr%5D.astro) · [Orders](../src/server/orders.ts) |
| লাইভ ডেটা | SSE প্রতিটি সংযোগে ১.৫ সেকেন্ড অন্তর revision ও access পড়ে। পরিবর্তনে বড় snapshot আনে। Owner snapshot পুরোনো অর্ডারও ফেরত দেয়। | Hibernating WebSocket এবং revision signal। View অনুযায়ী ছোট authenticated read, bounded fallback ও cursor-based history। [API](../src/pages/api/%5B...path%5D.ts) · [Snapshot](../src/server/workspaces.ts) · [Live client](../src/lib/client.ts) |
| ছবি ও অফলাইন | Logo ও dish image URL বা base64 হিসেবে DB payload-এ ঢুকতে পারে। PWA সংযোগ হারালে offline message দেখায়। | ছবি আলাদা object storage-এ বা pilot-এ সীমিত HTTPS source। Active service offline হলে স্পষ্ট status ও ম্যানুয়াল সার্ভিস। [Validation](../src/server/validation.ts) · [Service worker](../public/sw.js) |

বর্তমান ডিফল্টে `qrOpenOnly` বন্ধ থাকলে QR থেকেই visit তৈরি হতে পারে। এটি পাইলটে বন্ধ করতে হবে। বর্তমান checkout-এর idempotency `visit + guest + request_id`-এর ওপর এবং UI key মেমরিতে রাখে। ফলে একটি রেসপন্স হারানো, পেজ রিলোড ও visit বন্ধ হওয়া একসঙ্গে ঘটলে retry-এর ফল আলাদা করে যাচাই করতে হবে। বর্তমান order status-এ cancellation নেই। এতে অগ্রহণযোগ্য টিকিট ঠিক করা বা টেবিল বন্ধ করা আটকে যেতে পারে। [ডিফল্ট সেটিংস](../src/lib/model.ts) · [Checkout](../src/server/orders.ts) · [Guest UI](../src/components/GuestMenu.tsx)

## ৩. Functional requirements

| ID | কাজ | গ্রহণযোগ্য ফল |
| --- | --- | --- |
| FR-01 | মালিক onboarding ও workspace | আমন্ত্রিত মালিক verified identity দিয়ে ঢুকে রেস্তোরাঁর নাম, timezone, currency ও service preferences সেট করে মেনু প্রকাশ করতে পারবেন। এক অ্যাকাউন্ট একাধিক অনুমোদিত workspace বদলাতে পারবে। |
| FR-02 | Floor plan ও টেবিল | Konva 2D editor ও Three.js preview একই layout ব্যবহার করবে। Table ID move বা rename-এ স্থির থাকবে। দুই মালিক tab একসঙ্গে save করলে পুরোনো version স্পষ্ট conflict পাবে। খোলা visit-এর টেবিল archive করা যাবে না। |
| FR-03 | Menu ও প্রকাশ | Owner category, item, availability, integer minor-unit price, variant, add-on ও dietary label বদলাবেন। Menu preview দেখে প্রকাশ করতে পারবেন। মূল্য বা availability বদলালে checkout আবার review চাইবে। পুরোনো টিকিটে আগের নাম ও মূল্য থাকবে। |
| FR-04 | Staff ও permissions | Owner verified email-এ মেয়াদযুক্ত invite তৈরি করবেন। সফল পরিচয় যাচাই শেষে একবার redeem হবে। Waiter শুধু assigned table দেখতে ও চালাতে পারবেন। Kitchen প্রস্তুতির জন্য প্রয়োজনীয় অর্ডার তথ্য পাবে। Access বন্ধ হলে পরের fetch ও mutation-এ তা কার্যকর হবে। |
| FR-05 | QR ও visit | Owner চূড়ান্ত HTTPS domain থেকে QR print ও regenerate করতে পারবেন। মেয়াদোত্তীর্ণ বা archived QR-এ পরিষ্কার নির্দেশ দেখাবে। মালিক বা অনুমোদিত waiter visit খুলবেন। Guest menu পড়া যাবে, অর্ডার ও waiter request-এর জন্য visit activation লাগবে। |
| FR-06 | Checkout ও স্ট্যাটাস | অতিথি cart review, order note ও status পাবেন। Server মূল্য, item এবং visit যাচাই করবে। একই intent আবার পাঠালে একই টিকিট ফেরত আসবে। অন্য অতিথি বা পূর্ববর্তী visit-এর টিকিট দেখা যাবে না। প্রয়োজনে নতুন order staff confirmation-এর অপেক্ষায় থাকবে। |
| FR-07 | টেবিল সার্ভিস | Assigned waiter বা owner manual order, open visit, waiter call resolve ও অনুমোদন অনুযায়ী bill mark বা close করবেন। এক টেবিলে একটিই active visit। Close-এর আগে সব order terminal হবে। Bill mark একটি অপারেশনাল সংকেত। |
| FR-08 | Kitchen ও owner dashboard | বৈধ রূপান্তর `New → Accepted → Preparing → Ready → Served`। Kitchen `New → Accepted → Preparing → Ready` চালাতে পারে। Waiter নিজের টেবিলে `New → Accepted` ও `Ready → Served` করতে পারে। Draft-এ owner reason দিয়ে unserved ticket বাতিল করতে পারবেন। Cancelled টিকিট audit ও history-তে থাকবে। |
| FR-09 | ইতিহাস ও অপারেশন | Owner চলতি টিকিট, সময়সীমা দিয়ে পুরোনো টিকিট এবং owner-only CSV export পাবেন। বর্তমান tenant ও timezone প্রয়োগ হবে। অন্য টিমের জন্য আলাদা view। |
| FR-10 | বিচ্ছিন্ন সংযোগ | Waiter, kitchen ও guest স্ট্যাটাস পুরোনো হলে সেটি চিহ্নিত করবেন। নিশ্চিত response বা retry receipt পাওয়ার পরেই order confirmed দেখাবে। শিফটে ইন্টারনেট বন্ধ হলে কাগজে টিকিট, পরে owner যাচাই করে manual entry। |

**পরবর্তী রিলিজ।** Subscription billing, payment gateway, POS/প্রিন্টার integration, delivery, inventory, offline order queue ও বহু লোকেশনের সম্মিলিত রিপোর্ট। একটি workspace একটি রেস্তোরাঁ বা লোকেশন বোঝাবে। পাইলট শেষে প্রথম paid offer হতে পারে প্রতি লোকেশনের subscription, শুরুতে manual invoice ও server-side entitlement দিয়ে। Checkout total ও bill mark-কে বাজারে tax invoice বা payment confirmation হিসেবে উপস্থাপন করা যাবে না।

## ৪. Non-functional requirements

| বিষয় | পাইলটের মাপযোগ্য লক্ষ্য |
| --- | --- |
| Tenant isolation | Authenticated SSR, API, CSV, asset mutation ও realtime handshake-এ workspace ও role যাচাই। Cross-tenant test matrix-এ কোনো অননুমোদিত read বা write চলবে না। |
| Correctness | একই checkout intent-এ একটি টিকিট। একই table-এ একটি active visit। অবৈধ transition প্রত্যাখ্যান। ACK দেওয়ার আগে DB commit। |
| Performance | Warm service test-এ p95 order create ≤ ১ সেকেন্ড, active state API ≤ ৭৫০ ms ও kitchen update ≤ ৩ সেকেন্ড। Cold start আলাদা মাপতে হবে। Mid-range ফোনে throttled 4G-তে guest menu LCP p75 ≤ ২.৫ সেকেন্ড লক্ষ্য। |
| Capacity | ৫০ live screen বা guest tracker এবং ২০ dynamic requests/second ধরে ৩০ মিনিটের peak test। একটি ব্যস্ত রেস্তোরাঁয় অন্তত ২০টি একসঙ্গে checkout attempt, একই table-এর retry ও lock contention সহ। এর বাইরে ১০০ reconnect-এর burst এবং sustained daily quota আলাদা মাপতে হবে। |
| Availability | প্রকাশিত service hours-এ ৯৯.৫% internal pilot SLO। Core availability মাপতে QR open, checkout ও staff state আলাদা probe। পাইলট target হিসেবেই ব্যবহার করতে হবে। |
| Recovery | Recent incident-এ provider restore দিয়ে লক্ষ্য RPO ≤ ১৫ মিনিট ও RTO ≤ ২ ঘণ্টা, restore drill পাস করলে। Provider restore window পেরোলে দৈনিক independent encrypted dump থেকে লক্ষ্য RPO ≤ ২৪ ঘণ্টা। |
| Privacy | অতিথির জন্য account, email বা phone প্রয়োজন হবে না। Security log-এ token, order note, raw cookie বা raw IP রাখা যাবে না। Draft retention operational history ১৮০ দিন, audit ৯০ দিন, backup ১৪ দিন। বাজার ও চুক্তি স্থির হলে retention নিশ্চিত করতে হবে। |
| Accessibility | Order, checkout ও kitchen actions keyboard-এ চলবে। Status-এ text থাকবে। QR menu ও staff screen মোবাইলে ব্যবহারযোগ্য। 3D-এর পাশাপাশি 2D control থাকবে। |
| Operability | Request ID, error rate, checkout latency, realtime lag, quota, database growth এবং backup age দেখা যাবে। প্রতিটি launch blocker-এর জন্য owner ও recovery procedure নির্ধারণ। |

## ৫. সিস্টেম ডিজাইন ও নির্বাচিত স্ট্যাক

```mermaid
flowchart LR
    U["Owner, waiter, kitchen এবং অতিথি"] --> E["Cloudflare DNS, TLS ও WAF"]
    E --> A["Workers Static Assets"]
    E --> W["Astro SSR এবং একই origin-এর API"]
    W --> I["Google OpenID Connect"]
    W --> H["Hyperdrive ও pg"]
    H --> P["Neon PostgreSQL"]
    W --> D["Durable Object WebSocket"]
    D -. "Revision signal" .-> U
    B["Scheduled encrypted backup"] --> P
    B --> S["স্বতন্ত্র backup storage"]
```

| স্তর | প্রযুক্তি | কোথায় ও কীভাবে ব্যবহার হবে |
| --- | --- | --- |
| UI ও edge | Astro SSR, React islands, TypeScript, Tailwind, Cloudflare Workers Static Assets | Marketing prerender ও hashed assets CDN থেকে। Guest ও staff app SSR এবং JSON একই hostname-এ। FloorEditor, Konva ও Three.js lazy load থাকবে। [Astro Cloudflare adapter](https://docs.astro.build/en/guides/integrations-guide/cloudflare/) |
| Application | Astro API routes, Zod, Wrangler | একই deployable-এ Identity, Workspaces, Menu/Media, Floor/Tables, Visits/Orders ও Realtime modules। Catch-all handler থেকে service functions-এ transaction ও permission logic সরাতে হবে। Zod schema, per-route payload limits ও stable error codes থাকবে। |
| Storage | Neon PostgreSQL, Hyperdrive, `pg`, SQL migrations | PostgreSQL-এ সকল operational record। Hyperdrive দিয়ে request-scoped `pg.Client`, transaction জুড়ে একটি client, `finally`-তে connection release। Session, permissions, QR ও order-এর reads-এ Hyperdrive caching বন্ধ। বর্তমান SQL schema ও query interface ভিত্তি। PGlite শুধু লোকালে। [pg setup](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/node-postgres/) · [Connection behavior](https://developers.cloudflare.com/hyperdrive/concepts/how-hyperdrive-works/) |
| Identity | Google OpenID Connect, PostgreSQL app sessions | Owner/staff-এ managed Google sign-in, ছোট scoped app session এবং Workspace RBAC। Guests signed session ও visit activation ব্যবহার করবেন। পাইলটের identity ও migration সিদ্ধান্ত §৬-এ। [Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect) |
| Realtime | SQLite-backed Cloudflare Durable Objects, Hibernation WebSocket API | Workspace-ভিত্তিক actor, যেখানে staff/table/guest stream আলাদা routing scope পায়। কোনো order body socket-এ যাবে না। PostgreSQL থেকে authorized fetch। [WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) |
| Edge security | Cloudflare DNS/TLS, WAF Free, Turnstile | Production custom domain, staging private access, free WAF rules ও auth route-এ উপলব্ধ rate-limit rule। Turnstile শুধু enrollment ও abuse-prone flows-এ, server-side verification সহ। App স্তরে পৃথক account/table/visit limits। [Cloudflare WAF](https://developers.cloudflare.com/waf/) · [Turnstile](https://developers.cloudflare.com/turnstile/plans/) |
| Media | পাইলটে সীমিত HTTPS image source। Upload চালু হলে Cloudflare R2 Standard | v1 controlled launch-এ opt-in approved HTTPS image hosts এবং logo/dish image ছাড়াও পূর্ণ service। Upload চালু করার আগে bounded images, আলাদা media hostname, immutable keys ও tenant ownership। Backup object কখনো public media bucket-এ থাকবে না। [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |
| QA ও operations | বর্তমান Astro checks, Playwright, k6, CI, Workers metrics | PR-এ types, migration ও integration tests। Staging-এ mobile QR, multi-tenant E2E, Worker CPU/quotas, load/reconnect ও restore drill। CI থেকে production migrations এবং gated deploy। |

### বিকল্প আর্কিটেকচারের তুলনা

| বিকল্প | সুবিধা | খরচ ও সীমা | সিদ্ধান্ত |
| --- | --- | --- | --- |
| Workers + Hyperdrive + Neon | বর্তমান PostgreSQL constraints, transactions ও SQL রাখে। DB ও edge আলাদাভাবে স্কেল করা যায়। | Worker CPU ও statement quota, DB compute/egress, cold connection ও inter-region latency মাপতে হবে। | প্রস্তাবিত পাইলট। |
| Workers + D1 + Durable Objects | Cloudflare-এর মধ্যেই data plane। অনেক স্বতন্ত্র tenant database-এ ভবিষ্যতে ভাগ করা সম্ভব। | বর্তমান JSONB, UUID arrays, SQL locks ও PostgreSQL transaction logic-এর SQLite port লাগবে। প্রতিটি D1 database-এর query execution একবারে একটি করে। | Postgres-এর অপারেশনাল কারণ থাকলে পরবর্তী আলাদা মূল্যায়ন। [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) |
| Cloudflare edge + managed Node origin + PostgreSQL | বিদ্যমান standalone Node server দ্রুত চালানো যায়। Node-specific work-এর জন্য runtime বদল কম। | Always-on origin, proxy metrics ও পৃথক hosting budget দরকার। বর্তমান SSE fan-out এই পথেও বদলাতে হবে। | Worker CPU বা driver validation ব্যর্থ হলে fallback। |

## ৬. Backend flow, storage ও security

### Identity ও tenant boundary

পাইলটে staff Google account ব্যবহার করতে পারবে ধরে নেওয়া হয়েছে। এই সিদ্ধান্ত synchronous password hashing এবং নিজস্ব recovery email service লঞ্চের critical path থেকে সরায়। Production OAuth client-এ সুনির্দিষ্ট redirect URI ও minimal scopes থাকবে। প্রতিষ্ঠিত OIDC client দিয়ে authorization code, PKCE, state ও nonce যাচাই করতে হবে। Server issuer, audience, expiry ও signature যাচাই করে provider subject-কে internal `user_id`-এর সঙ্গে মেলাবে। Invite redeem-এ verified email মিলবে। Third-party email domain-এর Google identity হলে invitation channel-এ ইমেলের বর্তমান অধিকার আলাদাভাবে প্রমাণ করতে হবে অথবা pilot eligibility Google-managed email-এ সীমিত থাকবে। Workspace access PostgreSQL membership ও session থেকে নির্ধারিত হবে। Owner MFA enrollment onboarding-এ যাচাই করতে হবে। অ্যাপ থেকে MFA বাধ্যতামূলকভাবে যাচাই করার প্রয়োজন হলে enforced policy বা উপযুক্ত identity provider পাইলটের আগে স্থির করতে হবে। বিদ্যমান প্রোডাকশন অ্যাকাউন্ট থাকলে verified upgrade flow ও active session revoke করে migration করতে হবে। Public launch-এ password বা Google-বিহীন sign-in দরকার হলে managed auth নির্বাচন করে verification, MFA, recovery এবং email delivery আলাদা করে পরীক্ষা করতে হবে। [Google token validation](https://developers.google.com/identity/openid-connect/openid-connect)

প্রতি request-এ session, membership, module flag ও action permission enforce করতে হবে। Guest QR থেকে workspace ও table server নির্ধারণ করবে। `workspace_id` সহ composite foreign key এবং tenant-scoped repository methods ব্যবহার করতে হবে। PostgreSQL RLS policy যোগ করে app role-এ `BYPASSRLS` ও table ownership বন্ধ রাখতে হবে। Verified workspace context এবং প্রয়োজনীয় actor scope একই transaction-এ local setting দিয়ে বসবে। Auth lookup, tenant enumeration ও initial QR lookup-এ সংকীর্ণ আলাদা query বা resolver থাকবে, যার output দরকারি ক্ষেত্রেই সীমিত। Shared platform support access হলে আলাদা MFA account, সময়সীমা ও audit থাকবে।

Session cookie production-এ `__Host-` prefix, Secure, HttpOnly, SameSite এবং Path=/ ব্যবহার করবে। Server-side expiry, logout ও access revoke কার্যকর করতে হবে। Mutation-এ exact Origin, Fetch Metadata ও CSRF protection, websocket upgrade-এ exact Origin এবং current authorization। Guest ও staff cookies-এ আলাদা purpose-bound signing key বা token namespace। TLS, CSP, HSTS ও private routes-এ `Cache-Control: private, no-store` দিতে হবে। QR, invite ও callback URL-এর ওপর `Referrer-Policy: no-referrer` এবং telemetry-তে URL token redaction লাগবে। Staging ও production-এর DB, bindings, credentials ও data আলাদা থাকবে।

### QR থেকে Served পর্যন্ত

1. **Scan।** Static QR টেবিলের secret locator বহন করে। Server token hash দিয়ে active table খুঁজে read-only menu দেখাবে। বিদ্যমান একই QR আবার print করার জন্য owner-only recovery প্রয়োজন হলে token-এর encrypted copy রাখা যাবে, অথবা পুরোনো কার্ডের rollout পরিকল্পনা করে নতুন QR জারি করতে হবে। Print সবসময় canonical production origin ব্যবহার করবে।
2. **Visit।** অনুমোদিত staff visit খোলেন। Guest table-এ স্বল্পমেয়াদি visit PIN বা staff-issued activation পেয়ে নির্দিষ্ট active visit-এর সঙ্গে browser session bind করেন। PIN hash, attempt limit ও expiry থাকবে। স্থায়ী printed QR-এর ছবি হাতে থাকলেও visit credential ছাড়া order করা যাবে না। Close বা rotate-এ guest order access ও realtime scope বাতিল হবে।
3. **Submit।** Browser একটি checkout intent ID ধরে রাখে, timeout বা reload-এ একই ID দিয়ে retry করে। Server transaction-এ tenant, visit, guest grant, price, availability ও সীমা যাচাই করে। Visit row lock, unique intent key এবং canonical payload hash দিয়ে একই order ফেরাবে বা changed payload-এ conflict দেবে। Timeout-এর সময় client-এ অজানা ফল দেখাবে। Reconcile endpoint original operation scope-এ stable receipt status ফেরাবে, এমনকি নতুন visit শুরু হলেও। Closed visit-এ আগের order details দেখা যাবে না।
4. **Commit ও notify।** Orders, line-price snapshot, state change audit এবং monotonic revision একই PostgreSQL transaction-এ commit হবে। তারপর Worker Durable Object-কে revision পাঠাবে। Publish ব্যর্থ হলেও commit করা order অক্ষত থাকবে। Reconnect, focus ও সীমিত reconciliation fetch সর্বশেষ committed state ফিরিয়ে আনবে। Push delivery gap মাপা হবে। Pilot-এ fast recovery যথেষ্ট না হলে durable outbox ও bounded retries যোগ করতে হবে।
5. **Prepare, serve, close।** Owner, kitchen ও waiter-এর বৈধ transition যাচাইয়ের পরে order update ও audit একসঙ্গে হবে। Final authorization, close ও submit-এর lock order স্থির করতে হবে। Served বা Cancelled না হওয়া টিকিট থাকলে visit বন্ধ হবে না। Close-এর পরে একই টেবিলে নতুন visit পুরোনো guest scope পাবে না।

### Read model, realtime ও ডেটা বৃদ্ধি

- Guest menu, guest ticket, staff active tickets, floor/menu settings ও paginated history আলাদা response shape হবে। সংশ্লিষ্ট fields প্রয়োজন অনুযায়ী ফেরাতে হবে। Kitchen payload-এ staff directory, QR token বা guest identity থাকবে না।
- Durable Object-এ handshake-এ authorized scope tag ও expiry থাকবে। Actor শুধু relevant scope-এ পরিবর্তনের signal পাঠাবে। Membership/QR revoke-তে targeted socket close। Connection expiry ও প্রত্যেক API read-এ authorization socket lifecycle থেকে আলাদা সুরক্ষা দেয়। Client parallel refresh coalesce করবে, reconnect-এ jitter দেবে। Staff-এর foreground reconciliation ৫ মিনিটে একবার ও refocus-এ। Push unavailable হলে সীমিত backoff ও manual refresh, দীর্ঘ ব্যাপক polling এড়াতে quota budget। Guest status tracking শুধু active foreground order-এ।
- `users`, `members`, `workspaces`, `tables`, `visits`, `orders`, `items` ও `categories` থাকবে। যোগ হবে identity link, scoped idempotency receipt, per-scope revision ও audit events। Tenant/active visit, order history cursor, guest visit এবং session/invite expiry অনুযায়ী index বসবে। Owner summary query local business date ব্যবহার করবে।
- Floor plan-এর ৩৫০ object পর্যন্ত batch upsert করতে হবে। Busy workspace-এর lock hold time মেপে প্রথমে query count কমাতে হবে। Workspace lock থেকে visit/table locks-এ যাওয়ার আগে tenant-scoped price changes, ordered locks ও transition races পরীক্ষা করতে হবে।
- Retention job expired sessions, unused invites ও rate counters batch-এ সরাবে। Retention পেরোনো operational records-এ export এবং workspace deletion policy প্রয়োগ হবে। Original DB-তে restore overwrite করার আগে isolated environment-এ verification।

### Threat ও control

| ঝুঁকি | Control ও হাতে-কলমে যাচাই |
| --- | --- |
| অন্য রেস্তোরাঁ বা অর্পণবহির্ভূত টেবিল দেখা | A ও B workspace fixture দিয়ে list, detail, write, export ও socket পরীক্ষা। Route ID বদলালেও scoped result। Runtime role-এ PostgreSQL policy test। |
| QR copy, staff invite leakage ও session theft | Active visit activation, single-use invite, no-referrer, sanitized logs, short session expiry, rotation ও explicit revoke। Staff deactivate করে পুরোনো tab এবং socket পরীক্ষা। |
| Duplicate order, price mismatch ও race | Request replay, changed payload, network timeout, double-tap, simultaneous close, stale price এবং concurrent state transition test। |
| Abuse, oversized inputs ও bill shock | WAF/Turnstile, resource-scoped app limits, per-route request limits, allowed origins, canonical host, invite-only enrollment ও production demo বন্ধ। App quota এবং provider dashboard দুটোই মাপতে হবে। |
| Media ও browser data exposure | HTTPS allowlist, CSP report-only যাচাইয়ের পর enforce, third-party analytics ছাড়া QR pages। Upload enable হলে type/size যাচাই, image decode/re-encode, SVG ও arbitrary origin fetch বাদ। |

## ৭. Feasibility ও খরচ

### দৈনিক traffic model

ধরা হয়েছে ১০টি রেস্তোরাঁ, প্রতিটিতে ৮০ guest session ও ৪০ ticket/day। Platform-এ গড়ে ৪০ staff screen ছয় ঘণ্টা foreground-এ, peak-এ ৫০ live connection। Statement cost হলো design budget, বর্তমান query count থেকে নেওয়া benchmark নয়। Guest traffic-এ static files আলাদা এবং table checkout status reads change-driven pool-এ ধরা হয়েছে।

| কাজ | Worker requests/day | PostgreSQL statements/day |
| --- | ---: | ---: |
| ৮০০ guest session × ৪ dynamic request | ৩,২০০ | ৯,৬০০, গড়ে ৩/request |
| ১০০ staff starts × ৩ request | ৩০০ | ৯০০, গড়ে ৩/request |
| ৪০০ ticket × ৪ mutation, order create সহ গড় | ১,৬০০ | ১২,৮০০, গড়ে ৮/request |
| Change-driven status reads, ১০/ticket ধরে | ৪,০০০ | ১২,০০০, গড়ে ৩/request |
| ৪০ staff screen × ৬ ঘণ্টা × ১২ reconciliation/hour | ২,৮৮০ | ৮,৬৪০, গড়ে ৩/request |
| Menu edits, table visits, auth, retries ও monitoring-এর বরাদ্দ | ১,০০০ | ৪,০০০, গড়ে ৪/request |
| **মোট** | **১২,৯৮০** | **৪৭,৯৪০** |
| **সব traffic দ্বিগুণ হলে** | **২৫,৯৬০** | **৯৫,৮৮০** |

বিদ্যমান SSE-তে ৫০ staff stream × ৮ ঘণ্টা × ৩,৬০০ / ১.৫ = **৯৬০,০০০ polling cycle/day**। প্রতি cycle-এ session, membership ও revision পড়ায় প্রায় **২.৮৮ মিলিয়ন SQL statement/day**, snapshot fetch ছাড়াই। প্রস্তাবিত ডিজাইনে শুধু handshake, mutation ও নির্ধারিত reconciliation DB-তে যাবে। ১,০০০ socket upgrade ও ১,৬০০ notification RPC ধরলে প্রায় ২,৬০০ DO requests/day, control messages বা retry বাদে। DO active duration আলাদাভাবে মাপতে হবে।

| Service | প্রকাশিত Free allowance | পাইলটের খরচ ও সীমা |
| --- | --- | --- |
| Workers | ১০০,০০০ dynamic requests/day, প্রতি invocation ১০ ms CPU। Direct static asset requests free। | $0 লক্ষ্য। Request volume মডেলের মধ্যে। Slow CPU path-এ free limit আগে আসতে পারে। বড় JSON, layout save এবং first SSR deploy preview-তে profile করতে হবে। [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Hyperdrive | ১০০,০০০ DB statement/day, reset ০০:০০ UTC। | $0 লক্ষ্য। ২× scenario-তে ৯৬% usage। Shared account-এর অন্যান্য workload ও staging statement-এর জন্য buffer লাগবে। Layout ও active state batch করা জরুরি। [Hyperdrive pricing](https://developers.cloudflare.com/workers/platform/pricing/#hyperdrive) |
| Durable Objects | SQLite-backed objects, ১০০,০০০ requests/day ও ১৩,০০০ GB-s/day। | $0 লক্ষ্য। Hibernation usage dashboard দিয়ে ধরতে হবে। দৈনিক quota ফুরোলে realtime degraded mode। [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Neon PostgreSQL | ১০০ CU-hour/month, ১ GB storage/project, ৫ GB monthly egress/project এবং সর্বোচ্চ ৬ ঘণ্টা বা ১ GB পরিবর্তন পর্যন্ত instant restore window, যেটি আগে ফুরোয়। | $0 লক্ষ্য, compute ও egress আগে যাচাই করতে হবে। Free quota এবং restore policy vendor dashboard-এ confirm হবে। [Neon pricing](https://neon.com/pricing) · [Restore window](https://neon.com/blog/neon-free-plan-1-gb-per-project) |
| DNS, TLS, WAF ও identity | Cloudflare Free zone features, Turnstile Free, Google OIDC pilot Identity। | আলাদা mail delivery বা Node host রাখা হয়নি। নিজস্ব domain purchase ও renewal আলাদা budget। Google client config ও consent flow production credentials-এ যাচাই করতে হবে। [WAF plans](https://developers.cloudflare.com/waf/) · [Google OAuth setup](https://developers.google.com/identity/openid-connect/openid-connect) |
| Encrypted backup ও media | পাইলটে media upload বন্ধ। Existing private backup destination বা R2 Standard-এর ১০ GB-month free allowance ব্যবহারযোগ্য। | Backup destination ও scheduled runner পাইলটের আগে স্থির করতে হবে। R2 ব্যবহার করলে usage billing সম্ভব। Strict domain-only budget-এ existing encrypted storage/runner বেছে নিতে হবে। [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |

**Compute হিসাব।** ০.২৫ CU-তে ৮ ঘণ্টা/day × ৩০ দিন = ৬০ CU-hour। ১২ ঘণ্টায় ৯০ CU-hour, সারাদিন সচল থাকলে ১৮০ CU-hour। Actual autoscaling, connection pooling idle time, health checks ও backup runner-এর কারণে compute বেশি হতে পারে। Overnight probe-এ DB জাগিয়ে রাখার বদলে service hours-এর বাইরে shallow health check এবং Neon compute graph পরীক্ষা করতে হবে।

**Egress ও storage।** মডেলের ৪৭,৯৪০ statement/day-এ গড় outbound ২ KiB হলে মাসে আনুমানিক ২.৯৫ GB, ৪ KiB হলে ৫.৮৯ GB। গড়ে ছোট response বজায় রাখতে হবে, বিশেষ করে raw images ও owner history বাদ দিয়ে। ৪০০ order/day × ১৮০ দিন × ৩ KiB/order ≈ ২২১ MB শুধু order ও তার বরাদ্দ। Audit rows, index, rate counters, media ও database overhead মাপতে হবে। ১ GB DB limit বিবেচনায় media blob রাখা যাবে না।

**Capacity decision।** ৭০% quota-তে alert, ৮৫%-এ নতুন tenant onboarding থামিয়ে noncritical export/refresh কমানো, এবং forecast অনুযায়ী quota ফুরোনোর আগেই plan upgrade। উচ্চ traffic-এ Workers Paid-এর প্রকাশিত ভিত্তিমূল্য **$5/month** এবং Neon Launch compute **$0.106/CU-hour**। উদাহরণ হিসেবে ১৫০ CU-hour হলে compute $15.90, Workers base সহ **$20.90/month**। Storage, restore history, usage overage, optional services, কর এবং domain আলাদা। RPO, availability বা support বাধ্যবাধকতা মেটাতে হলে কেবল traffic threshold-এর অপেক্ষা করা যাবে না। [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Neon pricing](https://neon.com/pricing)

## ৮. Build order, deployment ও যাচাই

| ধাপ | ডেলিভারেবল | পরের ধাপের শর্ত |
| --- | --- | --- |
| ১. Worker feasibility | Staging Astro Cloudflare adapter ও Workers preview। Hyperdrive → Neon, migration role, runtime role ও tenant context। Auth callback, guest order transaction এবং worker CPU proof। DB region প্রথম pilot location-এর কাছাকাছি latency দিয়ে বাছাই। | Cold/warm latency, CU-hour trend, per-route CPU ও driver logs জানা। Unoptimized route ১০ ms ছাড়ালে slim করে আবার পরীক্ষা, অথবা paid Worker/Node fallback অনুযায়ী বাজেট সিদ্ধান্ত। |
| ২. Integrity ও security | Auth enrollment ও revocation, RBAC/RLS, QR activation, durable idempotency, cancellation ও audit, paginated history ও canonical domain। | Tenant isolation, retry, race ও invite tests পাস। Role matrix অনুযায়ী সমালোচনামূলক paths পাস। |
| ৩. Realtime ও operations | DO actor ও scoped invalidation, route-specific snapshots, quota metrics, alert, encrypted backup, privacy retention ও runbook। | Worker, Hyperdrive ও Neon quotas-এ operational headroom। ৩০ মিনিটের ২০ req/s run প্রায় ৩৬,০০০ request নেবে, তাই staging test-এর statement budget আগে হিসাব করে test split বা isolated budget দিতে হবে। WebSocket disconnect, DB outage, expiry, device reconnect ও isolated restore পরীক্ষায় ফল রেকর্ড করা। |
| ৪. Controlled launch | ৩টি রেস্তোরাঁয় staged onboarding, production QR print, actual devices দিয়ে full-shift dry run। Support owner ও incident contact নির্ধারণ। | সাত দিনের telemetry-তে capacity/quality target পূরণ হলে ধাপে আরও tenant। Free budget বা recovery target ভাঙলে paid plan বা সীমিত onboarding। |
| ৫. Commercial scale | Upgrade limits, export/deletion procedure, support response, manual invoicing ও entitlement policy। | ধারাবাহিকভাবে সংকীর্ণ query, indexes ও DB connection contention মাপা। প্রয়োজন দেখা দিলে live room scope আরও ভাগ, heavy report async এবং database/compute scale। |

**Deploy।** CI তে lockfile থেকে build, type check, regression suites ও isolated staging smoke। Production migration release job-এ, app role থেকে DDL বন্ধ। Expand → deploy → backfill → contract sequence রাখতে হবে, যাতে Worker version rollback পুরোনো schema compatibility-তে কাজ করে। Custom domain-এর DNS/TLS, canonical origin এবং invite/QR URLs একই production origin-এ যাচাই। Staging থেকে printed QR বিতরণ করা যাবে না। Partial deployment বা failed migration-এ নতুন release বন্ধ থাকবে। Schema rollback বা restore কেবল runbook দিয়ে, যাতে restore point-এর পরে নেওয়া orders শনাক্ত ও reconcile করা যায়।

**শিফট চলাকালীন incident।** DB write ব্যর্থ হলে order status unknown বা unavailable দেখিয়ে একই receipt key-তে retry। Realtime ব্যর্থ হলে staff bounded refresh বা manual refresh ব্যবহার করবেন। Edge quota block বা DB outage হলে restaurant কাগজে table ও ticket record করবে এবং recovery-র পর acknowledge করা order-এর সঙ্গে মিলিয়ে manual entry করবে। Incident notes-এ restaurant, UTC সময়, release version এবং request IDs থাকবে। Sensitive contents বাদ থাকবে।

**পাইলটের আগে মালিকের সিদ্ধান্ত।** প্রথম target market ও রেস্তোরাঁর service hours, প্রকৃত concurrent devices, Google account coverage ও owner MFA approach, visit PIN-এর service workflow, menu image upload-এর প্রয়োজন, independent encrypted backup destination এবং প্রথম paid upgrade-এর বাজেট। দীর্ঘ retention বা contractual availability প্রয়োজন হলে তার আগে recovery ও vendor plan পুনরায় নির্ধারণ করতে হবে।

**বর্তমান যাচাই।** `npm run check` ও `npm run check:story` পাস করেছে। Cloudflare deployment, production authentication, security regression suite, benchmark ও restore drill প্রস্তাবিত release gates।
