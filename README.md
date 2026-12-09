# Ascelstack Table

A restaurant operations app with a shared 2D and 3D floor plan, table QR menus, owner controls, a mobile waiter dashboard and a kitchen display.

## Run locally

Requires Node.js 22.23.4 or later.

```sh
npm ci
npm run dev
```

Open [localhost:4321](http://localhost:4321). **Explore live demo** creates a private Juniper House workspace with a floor plan, menu and sample orders. **Get started** opens setup for a new restaurant. Local development persists to embedded PostgreSQL in `.data/postgres` by default.

To test table QR cards on a phone, start with `npm run dev -- --host 0.0.0.0`. Open the app using the printed network address from an on-network device when generating cards. QR cards encode the current browser origin.

## Dashboard review

Run `npm run dev:review` and open [localhost:4322/login](http://127.0.0.1:4322/login). Choose **Owner**, **Waiter** or **Kitchen** under **Try a test account**. The accounts use `owner@table.test`, `waiter@table.test` and `kitchen@table.test`, all with password `TablePreview26!`.

The three accounts share a local Juniper House workspace with sample menus, tables, tickets and a guest request. Changes persist in `.data/dashboard-review`. Use **Switch test account** in the sidebar or open each role in a separate browser profile to follow an order as it moves between dashboards. Open **Owner → Tables & QR → a table → Open menu** to review the guest experience.

The review accounts are available only in loopback development with the local database.

Open the [guest QR preview](http://127.0.0.1:4322/review/guest) without signing in. Use **Use test location** and **Accept cookies** to place a test order. Owner and Kitchen can save a prep estimate on an active ticket and advance it while the guest page is open. The guest preview records orders in the Juniper House workspace and uses the same online ordering and game flows.

Place a guest order, then open **While you wait** to play Tray Match or Spot the Pair. The first completed game earns five coins and reveals the configured offer code for that visit. The sample workspace uses `JUNIPER5`. Owners can change the code and terms in **Settings → Guest rewards**. Staff handle redemption. A Google Business Profile link entered under **Guest feedback** appears after the guest’s orders have been served.

## Test on-site ordering

In **Owner → Settings → Ordering area**, open the map and place a pin, or use your device location. Set the radius and save. Then open a table’s guest menu through **Tables & QR**. In **Ordering permissions**, accept the ordering cookies and allow location before confirming a guest order. Start with the same device for both steps if you are testing locally.

Guest checkout and guest service actions require a current position within the saved area. On a phone connected to a development machine, use an HTTPS preview for browser location. Location samples are used for the request check and are not saved in the database.

## Configure and deploy

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` to a dedicated PostgreSQL database, `SESSION_SECRET` to a random value with at least 32 characters, and `PUBLIC_ORIGIN` to the final HTTPS origin. The application creates its initial schema on first database use.
2. Run `npm run check`, `npm run build` and `npm start`. Deploy the Astro Node server with its production dependencies and static assets.
3. Route HTTPS to the Node server. Keep response buffering disabled for `/api/*/events`. Set `TRUST_PROXY=1` only if the trusted proxy sets the rightmost forwarded client address. Use normal PostgreSQL backups and keep the session secret consistent across replicas.
4. Generate staff invitation links in **Staff** and share them with the invitee. Staff can install the app through supported browser installation controls on HTTPS or localhost.

Checkout supports optional staff confirmation and an option to require a staff-opened table visit. Guests can order and follow the ticket from the scanning browser. Owners can continue managing every order when either staff dashboard is disabled.

See [ARCHITECTURE.md](ARCHITECTURE.md) for data ownership, authorization and the order lifecycle.
