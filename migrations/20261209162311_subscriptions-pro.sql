-- AscelTable Pro subscriptions: one-click activation (payment provider comes later), a payment ledger
-- for revenue reporting, and central-admin stats.

create table if not exists public.subscription_payments (
  id bigserial primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  plan text not null,
  billing_interval text not null check (billing_interval in ('month','year')),
  amount integer not null check (amount >= 0),
  currency text not null default 'INR',
  provider text not null default 'manual',
  provider_ref text not null default '',
  paid_at timestamptz not null default now(),
  period_start timestamptz not null,
  period_end timestamptz not null,
  by_user text not null default ''
);
create index if not exists subscription_payments_at on public.subscription_payments(paid_at desc);
create index if not exists subscription_payments_restaurant on public.subscription_payments(restaurant_id, paid_at desc);
alter table public.subscription_payments enable row level security;
revoke all on public.subscription_payments from public, anon, authenticated;

-- Prices live here so the client can never choose an amount.
create or replace function public.app_plan_price(p_interval text) returns integer language sql immutable as $$
  select case p_interval when 'month' then 69900 when 'year' then 800000 end;
$$;

create or replace function public.app_subscription(p_restaurant uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('plan', s.plan, 'status', s.status, 'interval', s.billing_interval, 'amount', s.amount,
      'currency', s.currency, 'current_period_end', s.current_period_end,
      'active', s.status = 'active' and (s.current_period_end is null or s.current_period_end > now()))
    from public.subscriptions s where s.restaurant_id = p_restaurant), jsonb_build_object('plan', 'none', 'status', 'none', 'active', false));
$$;

create or replace function public.app_subscribe(p_restaurant uuid, p_interval text, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_amount integer := public.app_plan_price(p_interval); v_start timestamptz; v_end timestamptz; v_cur timestamptz;
begin
  if v_amount is null then raise exception 'unknown billing interval'; end if;
  perform public.app_lock(p_restaurant);
  select current_period_end into v_cur from public.subscriptions where restaurant_id = p_restaurant and status = 'active';
  v_start := greatest(now(), coalesce(v_cur, now()));
  v_end := v_start + case p_interval when 'year' then interval '1 year' else interval '1 month' end;
  insert into public.subscriptions(restaurant_id, plan, status, amount, currency, billing_interval, current_period_end, provider, updated_at)
       values (p_restaurant, 'pro', 'active', v_amount, 'INR', p_interval, v_end, 'manual', now())
  on conflict (restaurant_id) do update set plan = 'pro', status = 'active', amount = excluded.amount, currency = 'INR',
       billing_interval = excluded.billing_interval, current_period_end = excluded.current_period_end, provider = 'manual', updated_at = now();
  insert into public.subscription_payments(restaurant_id, plan, billing_interval, amount, period_start, period_end, by_user)
       values (p_restaurant, 'pro', p_interval, v_amount, v_start, v_end, p_by);
  update public.restaurants set plan = 'pro' where id = p_restaurant;
  insert into public.platform_events(kind, restaurant_id, detail) values ('subscription.started', p_restaurant, jsonb_build_object('interval', p_interval, 'amount', v_amount, 'by', p_by));
  return public.app_subscription(p_restaurant);
end $$;

-- Central admin: users, subscribers and revenue growth.
create or replace function public.admin_business(p_months integer default 12)
returns jsonb language sql stable security definer set search_path = public as $$
  with months as (
    select gs as m from generate_series(date_trunc('month', now()) - make_interval(months => greatest(1, least(p_months, 36)) - 1), date_trunc('month', now()), interval '1 month') gs
  )
  select jsonb_build_object(
    'users', (select count(distinct coalesce(clerk_user_id, email)) from public.members where not deleted and status <> 'removed'),
    'owners', (select count(distinct owner_clerk_id) from public.restaurants),
    'users_7d', (select count(distinct coalesce(clerk_user_id, email)) from public.members where created_at > now() - interval '7 days'),
    'restaurants', (select count(*) from public.restaurants),
    'active_subscriptions', (select count(*) from public.subscriptions where status = 'active' and (current_period_end is null or current_period_end > now())),
    'monthly_subscribers', (select count(*) from public.subscriptions where status = 'active' and billing_interval = 'month' and current_period_end > now()),
    'yearly_subscribers', (select count(*) from public.subscriptions where status = 'active' and billing_interval = 'year' and current_period_end > now()),
    'unsubscribed', (select count(*) from public.restaurants r where not exists (select 1 from public.subscriptions s where s.restaurant_id = r.id and s.status = 'active' and s.current_period_end > now())),
    'mrr', coalesce((select sum(case when billing_interval = 'year' then amount / 12 else amount end) from public.subscriptions where status = 'active' and current_period_end > now()), 0),
    'revenue_total', coalesce((select sum(amount) from public.subscription_payments), 0),
    'revenue_30d', coalesce((select sum(amount) from public.subscription_payments where paid_at > now() - interval '30 days'), 0),
    'months', coalesce((select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'),
        'revenue', coalesce((select sum(amount) from public.subscription_payments p where p.paid_at >= m and p.paid_at < m + interval '1 month'), 0),
        'new_subscriptions', (select count(*) from public.subscription_payments p where p.paid_at >= m and p.paid_at < m + interval '1 month'),
        'signups', (select count(*) from public.restaurants r where r.created_at >= m and r.created_at < m + interval '1 month')) order by m) from months), '[]'::jsonb),
    'recent_payments', coalesce((select jsonb_agg(x) from (
        select p.id, p.restaurant_id, r.name as restaurant, r.owner_email, p.billing_interval, p.amount, p.currency, p.paid_at, p.period_end, p.provider
          from public.subscription_payments p join public.restaurants r on r.id = p.restaurant_id order by p.paid_at desc limit 25) x), '[]'::jsonb)
  );
$$;

create or replace function public.admin_users(p_search text, p_limit integer, p_offset integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select m.email, max(m.name) as name, bool_or(m.clerk_user_id is not null) as joined, min(m.created_at) as since,
           jsonb_agg(jsonb_build_object('restaurant_id', r.id, 'restaurant', r.name, 'role', m.role, 'status', m.status,
             'subscription', coalesce(s.status, 'none'), 'interval', s.billing_interval, 'period_end', s.current_period_end)) as workspaces
      from public.members m join public.restaurants r on r.id = m.restaurant_id
      left join public.subscriptions s on s.restaurant_id = r.id
     where not m.deleted and (coalesce(p_search, '') = '' or m.email ilike '%' || p_search || '%' or m.name ilike '%' || p_search || '%' or r.name ilike '%' || p_search || '%')
     group by m.email order by min(m.created_at) desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x;
$$;

do $$ declare f text; begin
  foreach f in array array['app_plan_price(text)','app_subscription(uuid)','app_subscribe(uuid,text,text)','admin_business(integer)','admin_users(text,integer,integer)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
