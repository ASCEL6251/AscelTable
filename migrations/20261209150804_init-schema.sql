-- AscelTable core schema.
--
-- Access model: every table is reachable only through the AscelTable Worker, which authenticates
-- the caller (Clerk session or paired-device token), authorizes the action for the caller's role and
-- then calls the functions below with the project API key. Runtime roles (anon, authenticated) get no
-- table or function privileges, and RLS is enabled with no policies so a leaked anon key reads nothing.
--
-- Sync model: every synced row carries `rev`, taken from one global sequence on each write. A device
-- pulls rows with rev > its cursor. Writers and readers of one restaurant take a per-restaurant
-- advisory lock (exclusive for writes, shared for reads), so a pull never skips a write that took a
-- lower rev but committed later.

create sequence if not exists public.app_rev;

create or replace function public.app_touch() returns trigger language plpgsql as $$
begin
  new.rev := nextval('public.app_rev');
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- tenants and people

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  owner_clerk_id text not null,
  owner_email text not null,
  settings jsonb not null default '{}'::jsonb,
  onboarded boolean not null default false,
  status text not null default 'active' check (status in ('active','suspended','closed')),
  plan text not null default 'pilot',
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);
create index restaurants_owner on public.restaurants(owner_clerk_id);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  clerk_user_id text,
  email text not null check (email = lower(email)),
  name text not null default '',
  role text not null check (role in ('owner','manager')),
  status text not null default 'invited' check (status in ('invited','active','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev'),
  deleted boolean not null default false,
  unique (restaurant_id, email)
);
create index members_clerk on public.members(clerk_user_id) where clerk_user_id is not null;
create index members_email on public.members(email);

create table public.staff (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  role text not null check (role in ('waiter','kitchen','cashier','manager')),
  pin_hash text not null default '',
  color text not null default '#52644e',
  active boolean not null default true,
  sort integer not null default 0,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  mode text not null check (mode in ('floor','kitchen','cashier','any')),
  token_hash text not null unique,
  series text not null,
  created_by text not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev'),
  unique (restaurant_id, series)
);

create table public.pairing_codes (
  code_hash text primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  mode text not null check (mode in ('floor','kitchen','cashier','any')),
  name text not null,
  created_by text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

-- ---------------------------------------------------------------- floor and menu

create table public.areas (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  position integer not null default 0,
  width numeric not null default 12 check (width between 4 and 80),
  depth numeric not null default 8 check (depth between 4 and 80),
  floor text not null default '#e7ddc7',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

create table public.fixtures (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  area_id uuid not null,
  kind text not null check (kind in ('round','square','rectangle','booth','bar','wall','partition','entrance','exit','kitchen','counter','plant')),
  label text not null default '' check (length(label) <= 40),
  x numeric not null default 0, y numeric not null default 0,
  w numeric not null default 1 check (w between 0.1 and 40),
  h numeric not null default 1 check (h between 0.1 and 40),
  angle numeric not null default 0,
  seats integer not null default 0 check (seats between 0 and 40),
  color text not null default '#75513b',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

create table public.categories (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  position integer not null default 0,
  station text not null default 'kitchen',
  color text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

create table public.items (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid not null,
  name text not null check (length(name) between 1 and 100),
  short_code text not null default '' check (length(short_code) <= 12),
  description text not null default '' check (length(description) <= 400),
  price integer not null check (price between 0 and 100000000),
  tax_rate integer not null default 0 check (tax_rate between 0 and 10000),
  diet text not null default '' check (diet in ('','veg','nonveg','egg','vegan')),
  available boolean not null default true,
  options jsonb not null default '[]'::jsonb,
  position integer not null default 0,
  station text not null default '',
  image text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

-- ---------------------------------------------------------------- service

create table public.orders (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  number text not null default '',
  table_id uuid,
  table_label text not null default '',
  type text not null default 'dine_in' check (type in ('dine_in','takeaway','delivery')),
  status text not null default 'open' check (status in ('open','billing','closed','void')),
  guests integer not null default 0 check (guests between 0 and 200),
  staff_id uuid,
  staff_name text not null default '',
  note text not null default '' check (length(note) <= 500),
  customer_name text not null default '',
  customer_phone text not null default '',
  opened_at timestamptz not null default now(),
  bill_requested_at timestamptz,
  closed_at timestamptz,
  device_id uuid,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);
create index orders_open on public.orders(restaurant_id, status) where status in ('open','billing');
create index orders_opened on public.orders(restaurant_id, opened_at desc);

create table public.order_items (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null,
  item_id uuid,
  name text not null,
  qty integer not null check (qty between 1 and 999),
  unit_price integer not null check (unit_price between 0 and 100000000),
  tax_rate integer not null default 0 check (tax_rate between 0 and 10000),
  options jsonb not null default '[]'::jsonb,
  note text not null default '' check (length(note) <= 300),
  status text not null default 'pending' check (status in ('pending','sent','preparing','ready','served','void')),
  station text not null default 'kitchen',
  kot_id uuid,
  added_at timestamptz not null default now(),
  sent_at timestamptz, started_at timestamptz, ready_at timestamptz, served_at timestamptz,
  void_reason text not null default '',
  staff_id uuid,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);
create index order_items_order on public.order_items(restaurant_id, order_id);

create table public.kots (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null,
  number text not null,
  table_label text not null default '',
  staff_name text not null default '',
  sent_at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);

create table public.bills (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null,
  number text not null,
  status text not null default 'open' check (status in ('open','paid','void')),
  table_label text not null default '',
  customer_name text not null default '',
  customer_phone text not null default '',
  lines jsonb not null default '[]'::jsonb,
  taxes jsonb not null default '[]'::jsonb,
  subtotal integer not null default 0,
  discount integer not null default 0 check (discount >= 0),
  discount_reason text not null default '',
  service_charge integer not null default 0 check (service_charge >= 0),
  tax integer not null default 0 check (tax >= 0),
  round_off integer not null default 0,
  total integer not null default 0 check (total >= 0),
  payments jsonb not null default '[]'::jsonb,
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  created_by uuid,
  created_by_name text not null default '',
  settled_by_name text not null default '',
  void_reason text not null default '',
  printed integer not null default 0,
  device_id uuid,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev'),
  unique (restaurant_id, number)
);
create index bills_issued on public.bills(restaurant_id, issued_at desc);

create table public.audit_log (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  actor_id text not null default '',
  actor_name text not null default '',
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);
create index audit_restaurant on public.audit_log(restaurant_id, at desc);

create table public.applied_ops (
  op_id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  applied_at timestamptz not null default now()
);
create index applied_ops_age on public.applied_ops(applied_at);

-- Platform (central admin) tables.
create table public.subscriptions (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  plan text not null default 'pilot',
  status text not null default 'trialing' check (status in ('trialing','active','past_due','canceled','paused')),
  amount integer not null default 0,
  currency text not null default 'INR',
  billing_interval text not null default 'month' check (billing_interval in ('month','year')),
  current_period_end timestamptz,
  provider text not null default '',
  provider_ref text not null default '',
  updated_at timestamptz not null default now()
);

create table public.platform_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  level text not null default 'info' check (level in ('info','warn','error','security')),
  kind text not null,
  restaurant_id uuid,
  detail jsonb not null default '{}'::jsonb
);
create index platform_events_at on public.platform_events(at desc);

-- rev/updated_at on every synced table, plus per-restaurant rev indexes for pulls.
do $$
declare t text;
begin
  foreach t in array array['restaurants','members','staff','devices','areas','fixtures','categories','items','orders','order_items','kots','bills','audit_log'] loop
    execute format('create trigger %1$s_touch before insert or update on public.%1$I for each row execute function public.app_touch()', t);
    if t <> 'restaurants' then
      execute format('create index %1$s_rev on public.%1$I(restaurant_id, rev)', t);
    end if;
  end loop;
end $$;

-- Kitchen status only moves forward; a voided line stays void. Paid or voided bills cannot reopen.
create or replace function public.app_guard_item() returns trigger language plpgsql as $$
declare ranks constant text[] := array['pending','sent','preparing','ready','served'];
begin
  if old.status = 'void' then new.status := 'void'; return new; end if;
  if new.status <> 'void' and array_position(ranks, new.status) < array_position(ranks, old.status) then
    new.status := old.status;
  end if;
  return new;
end $$;
create trigger order_items_guard before update on public.order_items for each row execute function public.app_guard_item();

create or replace function public.app_guard_bill() returns trigger language plpgsql as $$
begin
  if old.status = 'void' then return old; end if;
  if old.status = 'paid' and new.status = 'open' then return old; end if;
  if old.status = 'paid' and new.status = 'paid' then
    -- Amounts of a settled bill are frozen; only printing counters may change.
    new.lines := old.lines; new.taxes := old.taxes; new.subtotal := old.subtotal; new.discount := old.discount;
    new.service_charge := old.service_charge; new.tax := old.tax; new.round_off := old.round_off; new.total := old.total;
    new.payments := old.payments; new.paid_at := old.paid_at;
  end if;
  return new;
end $$;
create trigger bills_guard before update on public.bills for each row execute function public.app_guard_bill();

-- ---------------------------------------------------------------- lock-down

do $$
declare t text;
begin
  foreach t in array array['restaurants','members','staff','devices','pairing_codes','areas','fixtures','categories','items','orders','order_items','kots','bills','audit_log','applied_ops','subscriptions','platform_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.app_rev from anon, authenticated;
