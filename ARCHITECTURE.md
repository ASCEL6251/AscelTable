# Ascelstack Table

Astro SSR serves public pages, staff pages and token-addressed guest menus. React islands manage live interaction. The Konva editor and the lazily loaded Three.js scene use one versioned JSON floor plan. A separate table record provides a stable operational identity for orders and QR cards.

Users belong to workspaces through role-bearing memberships. A workspace owns the layout, tables, menu categories, menu items, invitations, table visits, service requests and orders. Orders retain line names and prices as they were at checkout. Table records are archived when removed from the floor plan, preserving order history. The layout version guards concurrent editor saves.

Passwords use scrypt. Staff authentication uses random, hashed session tokens in HTTP-only cookies. Owners manage workspace configuration and all orders. Waiters operate only on assigned tables. Kitchen staff see order information and manage preparation. Feature flags gate staff access without removing memberships or operational records. Invitations use single-use expiring links.

A QR contains an opaque per-table secret. The server issues a signed browser-bound guest session tied to the current table visit. Rotating a QR or closing a visit invalidates its guest session. Checkout validates menu prices and options, uses a per-visit budget and a checkout idempotency key. Optional confirmation leaves orders in New until staff accepts them. Orders move from New to Accepted to Preparing to Ready to Served. Staff can only advance valid transitions for their role.

Server-sent events deliver change signals to staff and guests. Clients fetch an authorized snapshot after a change and on reconnect. The server reads PostgreSQL revision markers so changes propagate across processes. PostgreSQL is the deployment database. A local embedded PostgreSQL instance supports development with no external infrastructure.
