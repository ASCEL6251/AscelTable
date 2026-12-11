# Changelog

## 1.2.0 — 2026-12-11

Production hardening, billing and guest experience.

### Added
- **Bill designs:** 3 thermal (58 and 80 mm) and 15 full-page (A4 and A5) designs, including a GST tax invoice with amount in words. The owner sets a default; billing staff can pick another per bill if allowed. Optional automatic printing.
- **Billing flows:** four ready-made setups in Settings: waiters bill and collect, waiters bill and the owner collects, separate cashier, or waiters bill and a cashier collects.
- **GST switch:** turn tax off completely, or keep it with inclusive or exclusive prices and an optional CGST/SGST split.
- **Dish photo uploads** to R2, resized in the browser, alongside the free photo library.
- **Guest dark mode**, following the phone's setting, with a toggle.
- **Field encryption:** customer names and phone numbers on orders and bills are encrypted with AES-256-GCM before they reach the database.
- **Upstash Redis** in Singapore for cache and abuse counters, with Workers KV as a fallback.

### Changed
- The Worker now runs in Singapore, next to the database. Database calls dropped from 0.1–5 s (with occasional 15 s timeouts) to about 15–250 ms.
- Layered rate limits: a 10-second burst cap and a per-minute ceiling per IP, a separate budget for guest pages, and tight limits on sign-in, pairing, PIN entry, uploads and guessed QR codes.
- Guest order tracking polls only while something can still change, pauses in the background and backs off when asked.
- Uploaded photos are served from the edge cache.
- On mobile, the landing page menu button is a small table icon.
- README and ARCHITECTURE rewritten for the current system, with flowcharts and screenshots.

### Fixed
- Unreadable button text on the sign-in, sign-up and onboarding pages (dark text on dark green) and in the app's Install button.
- A second demo tab could hang on the loading screen.

### Security
- Database: the remaining helper functions and the `http` extension are no longer callable by client roles, and anything created later starts closed.
- Refused requests (429, bad origin) are logged with a hashed IP.

## 1.1.0

- Guest ordering from the table QR with waiter confirmation.
- About, Contact, Security, Refunds and Cookie pages, DPDP privacy notice, cookie banner and sign-up consent.
- Landing page: 3D dining room walkthrough with voice-over, demo video and dish photo strip.

## 1.0.0

- First release: floor plan in 2D and 3D, menu, staff with PINs, paired devices, orders, kitchen display, bills, offline sync and live updates.
