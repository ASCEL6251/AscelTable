-- AscelTable server functions. Called only by the Worker with the project API key.
-- The Worker has already authenticated the caller and authorized the action for its role.

-- The first schema migration originally named this column "interval"; normalize it.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='subscriptions' and column_name='interval') then
    alter table public.subscriptions rename column "interval" to billing_interval;
  end if;
end $$;

create or replace function public.app_lock(p_restaurant uuid, p_shared boolean default false)
returns void language plpgsql as $$
begin
  if p_shared then
    perform pg_advisory_xact_lock_shared(hashtextextended('asceltable:' || p_restaurant::text, 0));
  else
    perform pg_advisory_xact_lock(hashtextextended('asceltable:' || p_restaurant::text, 0));
  end if;
end $$;

-- Columns a client may write for each synced entity. id is the conflict key; restaurant_id is forced.
create or replace function public.app_entity(p_entity text, out tbl text, out cols text[], out insert_only boolean)
language plpgsql immutable as $$
begin
  insert_only := false;
  case p_entity
    when 'staff' then tbl := 'staff'; cols := array['id','name','role','pin_hash','color','active','sort','deleted'];
    when 'area' then tbl := 'areas'; cols := array['id','name','position','width','depth','floor','deleted'];
    when 'fixture' then tbl := 'fixtures'; cols := array['id','area_id','kind','label','x','y','w','h','angle','seats','color','deleted'];
    when 'category' then tbl := 'categories'; cols := array['id','name','position','station','color','deleted'];
    when 'item' then tbl := 'items'; cols := array['id','category_id','name','short_code','description','price','tax_rate','diet','available','options','position','station','image','deleted'];
    when 'order' then tbl := 'orders'; cols := array['id','number','table_id','table_label','type','status','guests','staff_id','staff_name','note','customer_name','customer_phone','opened_at','bill_requested_at','closed_at','device_id','deleted'];
    when 'order_item' then tbl := 'order_items'; cols := array['id','order_id','item_id','name','qty','unit_price','tax_rate','options','note','status','station','kot_id','added_at','sent_at','started_at','ready_at','served_at','void_reason','staff_id','deleted'];
    when 'kot' then tbl := 'kots'; cols := array['id','order_id','number','table_label','staff_name','sent_at','deleted'];
    when 'bill' then tbl := 'bills'; cols := array['id','order_id','number','status','table_label','customer_name','customer_phone','lines','taxes','subtotal','discount','discount_reason','service_charge','tax','round_off','total','payments','issued_at','paid_at','created_by','created_by_name','settled_by_name','void_reason','printed','device_id','deleted'];
    when 'audit' then tbl := 'audit_log'; cols := array['id','actor_id','actor_name','action','entity','entity_id','detail','at']; insert_only := true;
    else tbl := null; cols := null;
  end case;
end $$;

-- Applies a batch of client operations atomically per operation. Each op:
--   {"op_id": uuid, "entity": text, "row": {...}}
-- Ops already applied (same op_id) are acknowledged without re-applying, so clients can retry safely.
create or replace function public.app_apply_ops(p_restaurant uuid, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  op jsonb; ent record; rec jsonb; collist text; setlist text; n integer;
  acked jsonb := '[]'::jsonb; rejected jsonb := '[]'::jsonb; v_op uuid;
begin
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 500 then
    raise exception 'ops must be an array of at most 500 operations';
  end if;
  perform public.app_lock(p_restaurant);
  for op in select value from jsonb_array_elements(p_ops) loop
    begin
      v_op := (op->>'op_id')::uuid;
      if v_op is null then raise exception 'missing op_id'; end if;
      if exists (select 1 from public.applied_ops a where a.op_id = v_op) then
        acked := acked || to_jsonb(v_op::text);
        continue;
      end if;
      select * into ent from public.app_entity(op->>'entity');
      if ent.tbl is null then raise exception 'unknown entity'; end if;
      rec := op->'row';
      if jsonb_typeof(rec) <> 'object' or (rec->>'id') is null then raise exception 'row needs an id'; end if;

      select string_agg(quote_ident(c), ',' order by o),
             string_agg(format('%1$I = excluded.%1$I', c), ',' order by o) filter (where c <> 'id')
        into collist, setlist
        from unnest(ent.cols) with ordinality u(c, o)
       where rec ? c;

      if ent.insert_only or setlist is null then
        execute format('insert into public.%1$I (restaurant_id,%2$s) select $2,%2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict (id) do nothing', ent.tbl, collist)
          using rec, p_restaurant;
      else
        execute format('insert into public.%1$I (restaurant_id,%2$s) select $2,%2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict (id) do update set %3$s where %1$I.restaurant_id = $2', ent.tbl, collist, setlist)
          using rec, p_restaurant;
        get diagnostics n = row_count;
        if n = 0 then raise exception 'record belongs to another workspace'; end if;
      end if;
      insert into public.applied_ops(op_id, restaurant_id) values (v_op, p_restaurant);
      acked := acked || to_jsonb(v_op::text);
    exception when others then
      rejected := rejected || jsonb_build_object('op_id', op->>'op_id', 'error', left(sqlerrm, 200));
    end;
  end loop;
  return jsonb_build_object('acked', acked, 'rejected', rejected);
end $$;

-- Rows changed since a cursor. p_since = 0 returns a bootstrap snapshot: everything except service
-- history older than p_history_days (open orders are always included).
create or replace function public.app_pull(p_restaurant uuid, p_since bigint, p_limit integer default 1000, p_private boolean default false, p_history_days integer default 2)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; top bigint; cnt integer; maxrev bigint; horizon timestamptz := now() - make_interval(days => p_history_days);
begin
  perform public.app_lock(p_restaurant, true);
  top := (select last_value from public.app_rev);
  with r as (
    select 'restaurant' e, x.rev, jsonb_build_object('id',x.id,'name',x.name,'slug',x.slug,'settings',x.settings,'onboarded',x.onboarded,'status',x.status,'plan',x.plan,'owner_email',x.owner_email) d
      from public.restaurants x where x.id = p_restaurant and x.rev > p_since
    union all select 'staff', x.rev, to_jsonb(x) - 'restaurant_id' from public.staff x where x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'area', x.rev, to_jsonb(x) - 'restaurant_id' from public.areas x where x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'fixture', x.rev, to_jsonb(x) - 'restaurant_id' from public.fixtures x where x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'category', x.rev, to_jsonb(x) - 'restaurant_id' from public.categories x where x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'item', x.rev, to_jsonb(x) - 'restaurant_id' from public.items x where x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'order', x.rev, to_jsonb(x) - 'restaurant_id' from public.orders x where x.restaurant_id = p_restaurant and x.rev > p_since
      and (p_since > 0 or x.status in ('open','billing') or x.opened_at > horizon)
    union all select 'order_item', x.rev, to_jsonb(x) - 'restaurant_id' from public.order_items x where x.restaurant_id = p_restaurant and x.rev > p_since
      and (p_since > 0 or x.added_at > horizon or exists (select 1 from public.orders o where o.id = x.order_id and o.status in ('open','billing')))
    union all select 'kot', x.rev, to_jsonb(x) - 'restaurant_id' from public.kots x where x.restaurant_id = p_restaurant and x.rev > p_since
      and (p_since > 0 or x.sent_at > horizon)
    union all select 'bill', x.rev, to_jsonb(x) - 'restaurant_id' from public.bills x where x.restaurant_id = p_restaurant and x.rev > p_since
      and (p_since > 0 or x.status = 'open' or x.issued_at > horizon)
    union all select 'member', x.rev, to_jsonb(x) - 'restaurant_id' from public.members x where p_private and x.restaurant_id = p_restaurant and x.rev > p_since
    union all select 'device', x.rev, to_jsonb(x) - 'restaurant_id' - 'token_hash' - 'created_by' from public.devices x where p_private and x.restaurant_id = p_restaurant and x.rev > p_since
    order by 2
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('e', e, 'd', d) order by rev), '[]'::jsonb), count(*), max(rev)
    into result, cnt, maxrev from r;
  if cnt < p_limit then maxrev := greatest(top, p_since); end if;
  return jsonb_build_object('rows', result, 'rev', coalesce(maxrev, p_since), 'more', cnt >= p_limit);
end $$;

-- ---------------------------------------------------------------- identity and tenancy

create or replace function public.app_identity(p_clerk text, p_email text, p_verified boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if p_verified and p_email <> '' then
    for m in select id, restaurant_id from public.members
              where email = lower(p_email) and status = 'invited' and clerk_user_id is null and not deleted loop
      perform public.app_lock(m.restaurant_id);
      update public.members set clerk_user_id = p_clerk, status = 'active' where id = m.id;
    end loop;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('restaurant_id', r.id, 'name', r.name, 'slug', r.slug, 'role', mb.role,
      'onboarded', r.onboarded, 'status', r.status) order by r.created_at)
      from public.members mb join public.restaurants r on r.id = mb.restaurant_id
     where mb.clerk_user_id = p_clerk and mb.status = 'active' and not mb.deleted and r.status <> 'closed'), '[]'::jsonb);
end $$;

create or replace function public.app_create_restaurant(p_clerk text, p_email text, p_owner_name text, p_name text, p_slug text, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rid uuid; owned integer;
begin
  select count(*) into owned from public.restaurants where owner_clerk_id = p_clerk and status <> 'closed';
  if owned >= 5 then raise exception 'workspace limit reached'; end if;
  insert into public.restaurants(name, slug, owner_clerk_id, owner_email, settings, trial_ends_at)
       values (p_name, p_slug, p_clerk, lower(p_email), coalesce(p_settings, '{}'::jsonb), now() + interval '30 days')
    returning id into rid;
  insert into public.members(restaurant_id, clerk_user_id, email, name, role, status)
       values (rid, p_clerk, lower(p_email), coalesce(p_owner_name, ''), 'owner', 'active');
  insert into public.subscriptions(restaurant_id, plan, status, current_period_end)
       values (rid, 'pilot', 'trialing', now() + interval '30 days');
  insert into public.platform_events(kind, restaurant_id, detail) values ('restaurant.created', rid, jsonb_build_object('name', p_name));
  return jsonb_build_object('id', rid, 'slug', p_slug);
end $$;

create or replace function public.app_update_restaurant(p_restaurant uuid, p_name text, p_settings jsonb, p_onboarded boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.app_lock(p_restaurant);
  update public.restaurants
     set name = coalesce(nullif(p_name, ''), name),
         settings = settings || coalesce(p_settings, '{}'::jsonb),
         onboarded = coalesce(p_onboarded, onboarded)
   where id = p_restaurant;
  return (select jsonb_build_object('id', id, 'name', name, 'settings', settings, 'onboarded', onboarded) from public.restaurants where id = p_restaurant);
end $$;

create or replace function public.app_member_invite(p_restaurant uuid, p_email text, p_name text, p_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare mid uuid; existing uuid;
begin
  if p_role not in ('manager') then raise exception 'only managers can be invited'; end if;
  perform public.app_lock(p_restaurant);
  select clerk_user_id into existing from public.members where restaurant_id = p_restaurant and email = lower(p_email) and role = 'owner';
  if found then raise exception 'this email is the owner'; end if;
  insert into public.members(restaurant_id, email, name, role, status)
       values (p_restaurant, lower(p_email), coalesce(p_name, ''), p_role, 'invited')
  on conflict (restaurant_id, email) do update set role = excluded.role, name = excluded.name, deleted = false,
       status = case when public.members.clerk_user_id is null then 'invited' else 'active' end
  returning id into mid;
  return jsonb_build_object('id', mid);
end $$;

create or replace function public.app_member_remove(p_restaurant uuid, p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.app_lock(p_restaurant);
  update public.members set status = 'removed', deleted = true
   where id = p_member and restaurant_id = p_restaurant and role <> 'owner';
end $$;

-- ---------------------------------------------------------------- devices

create or replace function public.app_next_series(p_restaurant uuid) returns text language sql as $$
  select chr(65 + (n % 26)) || case when n >= 26 then (n / 26)::text else '' end
    from (select count(*)::integer n from public.devices where restaurant_id = p_restaurant) s;
$$;

create or replace function public.app_device_create(p_restaurant uuid, p_token_hash text, p_name text, p_mode text, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d record;
begin
  perform public.app_lock(p_restaurant);
  if (select count(*) from public.devices where restaurant_id = p_restaurant and revoked_at is null) >= 50 then
    raise exception 'device limit reached';
  end if;
  insert into public.devices(restaurant_id, name, mode, token_hash, series, created_by, last_seen_at)
       values (p_restaurant, p_name, p_mode, p_token_hash, public.app_next_series(p_restaurant), p_by, now())
    returning id, series, mode, name into d;
  return jsonb_build_object('id', d.id, 'series', d.series, 'mode', d.mode, 'name', d.name, 'restaurant_id', p_restaurant);
end $$;

create or replace function public.app_pair_create(p_restaurant uuid, p_code_hash text, p_mode text, p_name text, p_by text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.pairing_codes where expires_at < now() - interval '1 day';
  if (select count(*) from public.pairing_codes where restaurant_id = p_restaurant and used_at is null and expires_at > now()) >= 10 then
    raise exception 'too many open pairing codes';
  end if;
  insert into public.pairing_codes(code_hash, restaurant_id, mode, name, created_by, expires_at)
       values (p_code_hash, p_restaurant, p_mode, p_name, p_by, now() + interval '15 minutes');
end $$;

create or replace function public.app_pair_claim(p_code_hash text, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record;
begin
  update public.pairing_codes set used_at = now()
   where code_hash = p_code_hash and used_at is null and expires_at > now()
  returning * into c;
  if not found then return null; end if;
  if (select status from public.restaurants where id = c.restaurant_id) <> 'active' then return null; end if;
  return public.app_device_create(c.restaurant_id, p_token_hash, c.name, c.mode, 'pair:' || c.created_by);
end $$;

create or replace function public.app_device_auth(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select dv.id, dv.restaurant_id, dv.name, dv.mode, dv.series, dv.last_seen_at, r.status, r.name restaurant_name
    into d from public.devices dv join public.restaurants r on r.id = dv.restaurant_id
   where dv.token_hash = p_token_hash and dv.revoked_at is null;
  if not found then return null; end if;
  if d.last_seen_at is null or d.last_seen_at < now() - interval '10 minutes' then
    update public.devices set last_seen_at = now() where id = d.id;
  end if;
  return jsonb_build_object('id', d.id, 'restaurant_id', d.restaurant_id, 'name', d.name, 'mode', d.mode,
    'series', d.series, 'status', d.status, 'restaurant_name', d.restaurant_name);
end $$;

create or replace function public.app_device_update(p_restaurant uuid, p_device uuid, p_name text, p_mode text, p_revoke boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.app_lock(p_restaurant);
  update public.devices
     set name = coalesce(nullif(p_name, ''), name),
         mode = coalesce(nullif(p_mode, ''), mode),
         revoked_at = case when p_revoke then now() else revoked_at end
   where id = p_device and restaurant_id = p_restaurant;
end $$;

-- ---------------------------------------------------------------- reports

create or replace function public.app_report(p_restaurant uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb language sql security definer set search_path = public as $$
  with b as (
    select * from public.bills where restaurant_id = p_restaurant and status = 'paid' and not deleted
       and paid_at >= p_from and paid_at < p_to
  ), days as (
    select to_char(paid_at at time zone p_tz, 'YYYY-MM-DD') as day, count(*) bills, sum(total) total, sum(tax) tax, sum(discount) discount
      from b group by 1 order by 1
  ), pay as (
    select coalesce(p->>'method', 'other') method, sum((p->>'amount')::bigint) amount
      from b, jsonb_array_elements(b.payments) p group by 1 order by 2 desc
  ), lines as (
    select l->>'name' name, sum((l->>'qty')::integer) qty, sum((l->>'qty')::bigint * (l->>'unit_price')::bigint) amount
      from b, jsonb_array_elements(b.lines) l group by 1 order by 3 desc limit 20
  ), voids as (
    select count(*) n from public.bills where restaurant_id = p_restaurant and status = 'void' and issued_at >= p_from and issued_at < p_to
  )
  select jsonb_build_object(
    'bills', (select count(*) from b),
    'gross', coalesce((select sum(total) from b), 0),
    'tax', coalesce((select sum(tax) from b), 0),
    'discount', coalesce((select sum(discount) from b), 0),
    'guests', coalesce((select sum(o.guests) from public.orders o where o.id in (select order_id from b)), 0),
    'voids', (select n from voids),
    'days', coalesce((select jsonb_agg(to_jsonb(days)) from days), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(pay)) from pay), '[]'::jsonb),
    'top_items', coalesce((select jsonb_agg(to_jsonb(lines)) from lines), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------- central admin

create or replace function public.admin_overview()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'restaurants', (select count(*) from public.restaurants),
    'active', (select count(*) from public.restaurants where status = 'active'),
    'suspended', (select count(*) from public.restaurants where status = 'suspended'),
    'onboarded', (select count(*) from public.restaurants where onboarded),
    'new_7d', (select count(*) from public.restaurants where created_at > now() - interval '7 days'),
    'devices_online_24h', (select count(*) from public.devices where revoked_at is null and last_seen_at > now() - interval '24 hours'),
    'devices', (select count(*) from public.devices where revoked_at is null),
    'staff', (select count(*) from public.staff where not deleted and active),
    'orders_today', (select count(*) from public.orders where opened_at > date_trunc('day', now())),
    'gmv_30d', coalesce((select sum(total) from public.bills where status = 'paid' and paid_at > now() - interval '30 days'), 0),
    'bills_30d', (select count(*) from public.bills where status = 'paid' and paid_at > now() - interval '30 days'),
    'mrr', coalesce((select sum(case when billing_interval = 'year' then amount / 12 else amount end) from public.subscriptions where status = 'active'), 0),
    'subscriptions', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.subscriptions group by status) s), '{}'::jsonb),
    'signups_series', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d) from (
        select to_char(gs, 'YYYY-MM-DD') d, (select count(*) from public.restaurants r where r.created_at >= gs and r.created_at < gs + interval '1 day') n
          from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') gs) s), '[]'::jsonb),
    'gmv_series', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'total', t, 'bills', c) order by d) from (
        select to_char(gs, 'YYYY-MM-DD') d,
               coalesce((select sum(total) from public.bills b where b.status = 'paid' and b.paid_at >= gs and b.paid_at < gs + interval '1 day'), 0) t,
               (select count(*) from public.bills b where b.status = 'paid' and b.paid_at >= gs and b.paid_at < gs + interval '1 day') c
          from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') gs) s), '[]'::jsonb)
  );
$$;

create or replace function public.admin_restaurants(p_search text, p_status text, p_limit integer, p_offset integer)
returns jsonb language sql security definer set search_path = public as $$
  with r as (
    select r.id, r.name, r.slug, r.owner_email, r.status, r.plan, r.onboarded, r.created_at, r.trial_ends_at,
           s.status sub_status, s.amount sub_amount, s.currency sub_currency, s.current_period_end,
           (select count(*) from public.devices d where d.restaurant_id = r.id and d.revoked_at is null) devices,
           (select max(last_seen_at) from public.devices d where d.restaurant_id = r.id) last_seen_at,
           (select count(*) from public.staff st where st.restaurant_id = r.id and not st.deleted) staff,
           coalesce((select sum(total) from public.bills b where b.restaurant_id = r.id and b.status = 'paid' and b.paid_at > now() - interval '30 days'), 0) gmv_30d,
           (select count(*) from public.orders o where o.restaurant_id = r.id and o.opened_at > now() - interval '30 days') orders_30d,
           r.settings->>'currency' currency
      from public.restaurants r left join public.subscriptions s on s.restaurant_id = r.id
     where (coalesce(p_search, '') = '' or r.name ilike '%' || p_search || '%' or r.owner_email ilike '%' || p_search || '%' or r.slug ilike '%' || p_search || '%')
       and (coalesce(p_status, '') = '' or r.status = p_status)
     order by r.created_at desc
     limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb),
    'total', (select count(*) from public.restaurants x where (coalesce(p_search, '') = '' or x.name ilike '%' || p_search || '%' or x.owner_email ilike '%' || p_search || '%' or x.slug ilike '%' || p_search || '%') and (coalesce(p_status, '') = '' or x.status = p_status)))
  from r;
$$;

create or replace function public.admin_restaurant(p_id uuid)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'restaurant', (select to_jsonb(r) from public.restaurants r where r.id = p_id),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.restaurant_id = p_id),
    'members', coalesce((select jsonb_agg(jsonb_build_object('email', email, 'name', name, 'role', role, 'status', status)) from public.members where restaurant_id = p_id and not deleted), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'mode', mode, 'series', series, 'last_seen_at', last_seen_at, 'revoked_at', revoked_at)) from public.devices where restaurant_id = p_id), '[]'::jsonb),
    'counts', jsonb_build_object(
      'staff', (select count(*) from public.staff where restaurant_id = p_id and not deleted),
      'tables', (select count(*) from public.fixtures where restaurant_id = p_id and not deleted and kind in ('round','square','rectangle','booth','bar')),
      'items', (select count(*) from public.items where restaurant_id = p_id and not deleted),
      'orders', (select count(*) from public.orders where restaurant_id = p_id),
      'bills_paid', (select count(*) from public.bills where restaurant_id = p_id and status = 'paid')),
    'report_30d', public.app_report(p_id, now() - interval '30 days', now(), 'UTC'),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.at desc) from (select * from public.platform_events where restaurant_id = p_id order by at desc limit 30) e), '[]'::jsonb)
  );
$$;

create or replace function public.admin_set_status(p_id uuid, p_status text, p_by text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('active','suspended','closed') then raise exception 'invalid status'; end if;
  perform public.app_lock(p_id);
  update public.restaurants set status = p_status where id = p_id;
  insert into public.platform_events(level, kind, restaurant_id, detail) values ('security', 'restaurant.status', p_id, jsonb_build_object('status', p_status, 'by', p_by));
end $$;

create or replace function public.admin_set_subscription(p_id uuid, p_plan text, p_status text, p_amount integer, p_currency text, p_interval text, p_period_end timestamptz, p_by text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.subscriptions(restaurant_id, plan, status, amount, currency, billing_interval, current_period_end, updated_at)
       values (p_id, p_plan, p_status, p_amount, upper(p_currency), p_interval, p_period_end, now())
  on conflict (restaurant_id) do update set plan = excluded.plan, status = excluded.status, amount = excluded.amount,
       currency = excluded.currency, billing_interval = excluded.billing_interval, current_period_end = excluded.current_period_end, updated_at = now();
  perform public.app_lock(p_id);
  update public.restaurants set plan = p_plan where id = p_id;
  insert into public.platform_events(kind, restaurant_id, detail) values ('subscription.updated', p_id, jsonb_build_object('plan', p_plan, 'status', p_status, 'by', p_by));
end $$;

create or replace function public.admin_events(p_limit integer, p_level text)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.at desc), '[]'::jsonb) from (
    select e.*, r.name restaurant_name from public.platform_events e left join public.restaurants r on r.id = e.restaurant_id
     where coalesce(p_level, '') = '' or e.level = p_level
     order by e.at desc limit least(greatest(p_limit, 1), 500)) e;
$$;

create or replace function public.app_log_event(p_level text, p_kind text, p_restaurant uuid, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.platform_events(level, kind, restaurant_id, detail) values (p_level, left(p_kind, 80), p_restaurant, coalesce(p_detail, '{}'::jsonb));
$$;

create or replace function public.app_housekeeping()
returns jsonb language plpgsql security definer set search_path = public as $$
declare ops integer; codes integer; ev integer;
begin
  delete from public.applied_ops where applied_at < now() - interval '30 days'; get diagnostics ops = row_count;
  delete from public.pairing_codes where expires_at < now() - interval '1 day'; get diagnostics codes = row_count;
  delete from public.platform_events where at < now() - interval '180 days' and level = 'info'; get diagnostics ev = row_count;
  return jsonb_build_object('applied_ops', ops, 'pairing_codes', codes, 'events', ev);
end $$;

-- Only the project admin role (API key) may execute these.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'app\_%' or p.proname like 'admin\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
