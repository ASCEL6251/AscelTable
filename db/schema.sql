CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, password text NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
 id uuid PRIMARY KEY, name text NOT NULL, settings jsonb NOT NULL, layout jsonb NOT NULL,
 layout_version integer NOT NULL DEFAULT 0, revision bigint NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS members (
 workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE, user_id uuid REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('owner','waiter','kitchen')), active boolean NOT NULL DEFAULT true,
 assigned uuid[] NOT NULL DEFAULT '{}', PRIMARY KEY(workspace_id,user_id)
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token text PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE CASCADE, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS invitations (
 token text PRIMARY KEY, workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
 email text NOT NULL, role text NOT NULL CHECK (role IN ('waiter','kitchen')), expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS tables (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), label text NOT NULL,
 seats integer NOT NULL, qr text UNIQUE NOT NULL, archived boolean NOT NULL DEFAULT false,
 UNIQUE(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS categories (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), name text NOT NULL,
 position integer NOT NULL, UNIQUE(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS items (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id),
 category_id uuid NOT NULL, name text NOT NULL, description text NOT NULL, image text NOT NULL,
 price integer NOT NULL CHECK(price >= 0), dietary text NOT NULL, available boolean NOT NULL,
 options jsonb NOT NULL, position integer NOT NULL,
 FOREIGN KEY(workspace_id,category_id) REFERENCES categories(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS visits (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL, table_id uuid NOT NULL, opened timestamptz NOT NULL DEFAULT now(),
 closed timestamptz, bill boolean NOT NULL DEFAULT false, FOREIGN KEY(workspace_id,table_id) REFERENCES tables(workspace_id,id),
 UNIQUE(workspace_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_visit ON visits(table_id) WHERE closed IS NULL;
CREATE TABLE IF NOT EXISTS orders (
 id uuid PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY, workspace_id uuid NOT NULL,
 visit_id uuid NOT NULL, guest text NOT NULL, request_id uuid NOT NULL,
 status text NOT NULL CHECK (status IN ('New','Accepted','Preparing','Ready','Served')),
 lines jsonb NOT NULL, note text NOT NULL, total integer NOT NULL, placed timestamptz NOT NULL DEFAULT now(),
 changed timestamptz NOT NULL DEFAULT now(), preparing_at timestamptz, ready_at timestamptz, UNIQUE(visit_id,guest,request_id),
 FOREIGN KEY(workspace_id,visit_id) REFERENCES visits(workspace_id,id)
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_minutes integer CHECK (prep_minutes BETWEEN 1 AND 240);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_estimated_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_estimated_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS service_requests (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL, visit_id uuid NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 resolved boolean NOT NULL DEFAULT false, FOREIGN KEY(workspace_id,visit_id) REFERENCES visits(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS rate_limits (
 key text PRIMARY KEY, attempts integer NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_workspace_placed ON orders(workspace_id,placed DESC);
CREATE INDEX IF NOT EXISTS visits_workspace_table ON visits(workspace_id,table_id);

CREATE TABLE IF NOT EXISTS guest_rewards (
 visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
 guest text NOT NULL, coupon_code text NOT NULL, coupon_details text NOT NULL,
 PRIMARY KEY(visit_id,guest)
);
