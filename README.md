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

## Configure and deploy

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` to a dedicated PostgreSQL database, `SESSION_SECRET` to a random value with at least 32 characters, and `PUBLIC_ORIGIN` to the final HTTPS origin. The application creates its initial schema on first database use.
2. Run `npm run check`, `npm run build` and `npm start`. Deploy the Astro Node server with its production dependencies and static assets.
3. Route HTTPS to the Node server. Keep response buffering disabled for `/api/*/events`. Set `TRUST_PROXY=1` only if the trusted proxy sets the rightmost forwarded client address. Use normal PostgreSQL backups and keep the session secret consistent across replicas.
4. Generate staff invitation links in **Staff** and share them with the invitee. Staff can install the app through supported browser installation controls on HTTPS or localhost.

Checkout supports optional staff confirmation and an option to require a staff-opened table visit. Guests can order and follow the ticket from the scanning browser. Owners can continue managing every order when either staff dashboard is disabled.

See [ARCHITECTURE.md](ARCHITECTURE.md) for data ownership, authorization and the order lifecycle.
