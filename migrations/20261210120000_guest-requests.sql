-- Guest requests from the table QR code: an order to confirm, a call for the waiter, or the bill.
--
-- Guests never write orders directly. The public Worker endpoint calls app_guest_request(), which
-- prices every line from the live menu, so a guest cannot set prices. The request then syncs to the
-- restaurant's devices like any other row; a waiter accepts it, which turns it into a normal order
-- that goes to the kitchen. Devices may only change the handling columns (see app_entity below).

create table if not exists public.guest_requests (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  qr_code text not null default '',
  table_id uuid,
  table_label text not null default '',
  kind text not null check (kind in ('order','call','bill')),
  status text not null default 'new' check (status in ('new','accepted','declined','done')),
  lines jsonb not null default '[]'::jsonb,
  note text not null default '' check (length(note) <= 300),
  total integer not null default 0,
  created_at timestamptz not null default now(),
  handled_by uuid,
  handled_name text not null default '',
  handled_at timestamptz,
  order_id uuid,
  item_ids jsonb not null default '[]'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  rev bigint not null default nextval('public.app_rev')
);
create index if not exists guest_requests_rev on public.guest_requests(restaurant_id, rev);
create index if not exists guest_requests_table on public.guest_requests(restaurant_id, table_id, status);
drop trigger if exists guest_requests_touch on public.guest_requests;
create trigger guest_requests_touch before insert or update on public.guest_requests for each row execute function public.app_touch();
alter table public.guest_requests enable row level security;
revoke all on public.guest_requests from public, anon, authenticated;

-- What the guest asked for never changes after it is sent, and a handled request stays handled.
create or replace function public.app_guard_guest_request() returns trigger language plpgsql as $$
begin
  new.kind := old.kind; new.lines := old.lines; new.total := old.total; new.note := old.note;
  new.table_id := old.table_id; new.table_label := old.table_label; new.qr_code := old.qr_code; new.created_at := old.created_at;
  if old.status <> 'new' then
    new.status := old.status; new.handled_by := old.handled_by; new.handled_name := old.handled_name; new.handled_at := old.handled_at;
    new.order_id := old.order_id; new.item_ids := old.item_ids;
  end if;
  return new;
end $$;
drop trigger if exists guest_requests_guard on public.guest_requests;
create trigger guest_requests_guard before update on public.guest_requests for each row execute function public.app_guard_guest_request();

-- Devices may only mark a request handled.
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
    when 'guest_request' then tbl := 'guest_requests'; cols := array['id','status','handled_by','handled_name','handled_at','order_id','item_ids'];
    else tbl := null; cols := null;
  end case;
end $$;

-- Pull: add guest requests (recent ones on first sync).
create or replace function public.app_pull(p_restaurant uuid, p_since bigint, p_limit integer default 1000, p_private boolean default false, p_history_days integer default 2)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; top bigint; cnt integer; maxrev bigint; horizon timestamptz := now() - make_interval(days => p_history_days);
begin
  perform public.app_lock(p_restaurant, true);
  top := (select last_value from public.app_rev);
  with r as (
    select 'restaurant' e, rw.rev, jsonb_build_object('id',rw.id,'name',rw.name,'slug',rw.slug,'settings',rw.settings,'onboarded',rw.onboarded,'status',rw.status,'plan',rw.plan,'owner_email',rw.owner_email) d
      from public.restaurants rw where rw.id = p_restaurant and rw.rev > p_since
    union all select 'staff', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.staff rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'area', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.areas rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'fixture', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.fixtures rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'category', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.categories rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'item', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.items rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'order', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.orders rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
      and (p_since > 0 or rw.status in ('open','billing') or rw.opened_at > horizon)
    union all select 'order_item', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.order_items rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
      and (p_since > 0 or rw.added_at > horizon or exists (select 1 from public.orders o where o.id = rw.order_id and o.status in ('open','billing')))
    union all select 'kot', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.kots rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
      and (p_since > 0 or rw.sent_at > horizon)
    union all select 'bill', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.bills rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
      and (p_since > 0 or rw.status = 'open' or rw.issued_at > horizon)
    union all select 'guest_request', rw.rev, to_jsonb(rw) - 'restaurant_id' - 'qr_code' from public.guest_requests rw where rw.restaurant_id = p_restaurant and rw.rev > p_since
      and (p_since > 0 or rw.status = 'new' or rw.created_at > now() - interval '12 hours')
    union all select 'member', rw.rev, to_jsonb(rw) - 'restaurant_id' from public.members rw where p_private and rw.restaurant_id = p_restaurant and rw.rev > p_since
    union all select 'device', rw.rev, to_jsonb(rw) - 'restaurant_id' - 'token_hash' - 'created_by' from public.devices rw where p_private and rw.restaurant_id = p_restaurant and rw.rev > p_since
    order by 2
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('e', e, 'd', d) order by rev), '[]'::jsonb), count(*), max(rev)
    into result, cnt, maxrev from r;
  if cnt < p_limit then maxrev := greatest(top, p_since); end if;
  return jsonb_build_object('rows', result, 'rev', coalesce(maxrev, p_since), 'more', cnt >= p_limit);
end $$;
revoke execute on function public.app_pull(uuid, bigint, integer, boolean, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- public guest functions (Worker only)

-- The table behind a QR code, or null when the code cannot take guest requests.
create or replace function public.app_guest_table(p_code text)
returns table(restaurant_id uuid, table_id uuid, table_label text, restaurant_name text, settings jsonb)
language sql stable security definer set search_path = public as $$
  select q.restaurant_id, q.table_id, coalesce(nullif(f.label, ''), q.label), r.name, r.settings
    from public.qr_codes q
    join public.restaurants r on r.id = q.restaurant_id
    left join public.fixtures f on f.id = q.table_id and f.restaurant_id = q.restaurant_id and not f.deleted
   where q.code = lower(p_code) and q.kind = 'table' and q.active and not q.blocked and r.status = 'active' and q.table_id is not null;
$$;

create or replace function public.app_guest_menu(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t record;
begin
  select * into t from public.app_guest_table(p_code);
  if t.restaurant_id is null then return null; end if;
  return jsonb_build_object(
    'restaurant', t.restaurant_name,
    'table', t.table_label,
    'currency', coalesce(t.settings->>'currency', 'INR'),
    'locale', coalesce(t.settings->>'locale', 'en-IN'),
    'ordering', coalesce((t.settings->'features'->>'guestOrders')::boolean, true),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.position, c.name)
      from public.categories c where c.restaurant_id = t.restaurant_id and not c.deleted), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'category_id', i.category_id, 'name', i.name, 'description', i.description,
        'price', i.price, 'diet', i.diet, 'available', i.available, 'options', i.options, 'image', i.image) order by i.position, i.name)
      from public.items i where i.restaurant_id = t.restaurant_id and not i.deleted), '[]'::jsonb));
end $$;

-- Creates one guest request. Lines are [{item_id, qty, options: [option id], note}], priced here.
-- Returns {id, restaurant_id} or raises a readable error.
create or replace function public.app_guest_request(p_code text, p_id uuid, p_kind text, p_lines jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record; ln jsonb; it record; opt jsonb; picked jsonb; qty integer; unit integer; priced jsonb := '[]'::jsonb; total integer := 0;
  existing uuid; open_count integer;
begin
  select * into t from public.app_guest_table(p_code);
  if t.restaurant_id is null then raise exception 'guest: This table QR code is not active. Please ask the staff.'; end if;
  if p_kind not in ('order','call','bill') then raise exception 'guest: Unknown request.'; end if;
  perform public.app_lock(t.restaurant_id);

  select id into existing from public.guest_requests where id = p_id;
  if existing is not null then
    return jsonb_build_object('id', p_id, 'restaurant_id', t.restaurant_id, 'repeat', true);
  end if;

  -- One open call or bill request per table is enough.
  if p_kind <> 'order' then
    select id into existing from public.guest_requests
     where restaurant_id = t.restaurant_id and table_id = t.table_id and kind = p_kind and status = 'new' and not deleted limit 1;
    if existing is not null then return jsonb_build_object('id', existing, 'restaurant_id', t.restaurant_id, 'repeat', true); end if;
  else
    if coalesce((t.settings->'features'->>'guestOrders')::boolean, true) = false then
      raise exception 'guest: Ordering from the table is turned off here. Please call your waiter.';
    end if;
    select count(*) into open_count from public.guest_requests
     where restaurant_id = t.restaurant_id and table_id = t.table_id and kind = 'order' and status = 'new' and not deleted;
    if open_count >= 3 then raise exception 'guest: Your waiter has not confirmed your earlier orders yet. Please wait a moment.'; end if;
    if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'guest: Your order is empty.'; end if;
    if jsonb_array_length(p_lines) > 30 then raise exception 'guest: Too many dishes in one order.'; end if;
    for ln in select value from jsonb_array_elements(p_lines) loop
      qty := coalesce((ln->>'qty')::integer, 0);
      if qty < 1 or qty > 20 then raise exception 'guest: Choose between 1 and 20 of each dish.'; end if;
      select i.id, i.name, i.price, i.options, i.available into it
        from public.items i where i.id = (ln->>'item_id')::uuid and i.restaurant_id = t.restaurant_id and not i.deleted;
      if it.id is null or not it.available then raise exception 'guest: % is no longer available.', coalesce(it.name, 'A dish'); end if;
      unit := it.price; picked := '[]'::jsonb;
      for opt in select o.value from jsonb_array_elements(coalesce(it.options, '[]'::jsonb)) o
                  where jsonb_typeof(ln->'options') = 'array' and (ln->'options') ? (o.value->>'id') loop
        unit := unit + coalesce((opt->>'price')::integer, 0);
        picked := picked || jsonb_build_object('name', opt->>'name', 'price', coalesce((opt->>'price')::integer, 0));
      end loop;
      priced := priced || jsonb_build_object('item_id', it.id, 'name', it.name, 'qty', qty, 'unit_price', unit, 'options', picked, 'note', left(coalesce(ln->>'note', ''), 140));
      total := total + unit * qty;
    end loop;
  end if;

  insert into public.guest_requests(id, restaurant_id, qr_code, table_id, table_label, kind, lines, note, total)
  values (p_id, t.restaurant_id, lower(p_code), t.table_id, t.table_label, p_kind, priced, left(coalesce(p_note, ''), 300), total);
  return jsonb_build_object('id', p_id, 'restaurant_id', t.restaurant_id, 'repeat', false);
end $$;

-- Status of the guest's own requests (by id, from this table only), with kitchen progress once accepted.
create or replace function public.app_guest_status(p_code text, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t record;
begin
  select * into t from public.app_guest_table(p_code);
  if t.restaurant_id is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', g.id, 'kind', g.kind, 'status', g.status, 'lines', g.lines, 'total', g.total, 'created_at', g.created_at,
      'handled_name', g.handled_name, 'handled_at', g.handled_at,
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', oi.name, 'qty', oi.qty, 'status', oi.status) order by oi.added_at)
         from public.order_items oi where oi.restaurant_id = t.restaurant_id and not oi.deleted
          and oi.id::text in (select jsonb_array_elements_text(g.item_ids))), '[]'::jsonb)
    ) order by g.created_at desc)
    from public.guest_requests g
   where g.restaurant_id = t.restaurant_id and g.table_id = t.table_id and g.id = any(p_ids[1:20]) and g.created_at > now() - interval '12 hours'), '[]'::jsonb);
end $$;

revoke execute on function public.app_guest_table(text) from public, anon, authenticated;
revoke execute on function public.app_guest_menu(text) from public, anon, authenticated;
revoke execute on function public.app_guest_request(text, uuid, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.app_guest_status(text, uuid[]) from public, anon, authenticated;
