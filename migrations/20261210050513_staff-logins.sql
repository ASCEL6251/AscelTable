-- Staff and restaurant sign-in, owned and managed by the restaurant owner.
-- Server-only: these tables never sync to devices and are not reachable with the anon/authenticated roles.

create table if not exists public.staff_logins (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind text not null check (kind in ('restaurant', 'staff')),
  staff_id uuid references public.staff(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 200),
  password_hash text not null,
  enabled boolean not null default true,
  failed integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'staff') = (staff_id is not null))
);
create unique index if not exists staff_logins_email on public.staff_logins(email);
create unique index if not exists staff_logins_one_restaurant on public.staff_logins(restaurant_id) where kind = 'restaurant';
create unique index if not exists staff_logins_one_staff on public.staff_logins(staff_id) where staff_id is not null;

create table if not exists public.staff_pins (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  pin_mac text not null,
  failed integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.staff_logins enable row level security;
alter table public.staff_pins enable row level security;
revoke all on public.staff_logins from anon, authenticated;
revoke all on public.staff_pins from anon, authenticated;

-- Look up a login by email for the sign-in endpoint.
create or replace function public.app_login_find(p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l record;
begin
  select sl.*, r.status restaurant_status, r.name restaurant_name, s.role staff_role, s.name staff_name, s.color staff_color,
         (s.id is null or (s.active and not s.deleted)) staff_ok
    into l
    from public.staff_logins sl
    join public.restaurants r on r.id = sl.restaurant_id
    left join public.staff s on s.id = sl.staff_id
   where sl.email = lower(trim(p_email));
  if not found then return null; end if;
  return jsonb_build_object('id', l.id, 'restaurant_id', l.restaurant_id, 'restaurant_name', l.restaurant_name, 'restaurant_status', l.restaurant_status,
    'kind', l.kind, 'staff_id', l.staff_id, 'staff_role', l.staff_role, 'staff_name', l.staff_name, 'staff_color', l.staff_color,
    'password_hash', l.password_hash, 'enabled', l.enabled and l.staff_ok, 'locked', coalesce(l.locked_until > now(), false));
end $$;

-- Record a sign-in attempt. Five wrong passwords lock the login for 15 minutes.
create or replace function public.app_login_mark(p_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update public.staff_logins set failed = 0, locked_until = null, last_login_at = now() where id = p_id;
  else
    update public.staff_logins
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '15 minutes' else locked_until end
     where id = p_id;
  end if;
end $$;

create or replace function public.app_login_list(p_restaurant uuid)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'staff_id', staff_id, 'email', email, 'enabled', enabled,
           'locked', coalesce(locked_until > now(), false), 'last_login_at', last_login_at, 'updated_at', updated_at) order by kind, email), '[]'::jsonb)
    from public.staff_logins where restaurant_id = p_restaurant;
$$;

-- Create or update the restaurant login or one staff member's login. p_hash null keeps the current password.
create or replace function public.app_login_save(p_restaurant uuid, p_kind text, p_staff uuid, p_email text, p_hash text, p_enabled boolean, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare existing uuid; v_email text := lower(trim(p_email)); other uuid;
begin
  perform public.app_lock(p_restaurant);
  if p_kind not in ('restaurant', 'staff') then raise exception 'invalid kind'; end if;
  if p_kind = 'staff' and not exists (select 1 from public.staff where id = p_staff and restaurant_id = p_restaurant and not deleted) then
    raise exception 'staff not found';
  end if;
  select id into other from public.staff_logins where email = v_email;
  if p_kind = 'restaurant' then
    select id into existing from public.staff_logins where restaurant_id = p_restaurant and kind = 'restaurant';
  else
    select id into existing from public.staff_logins where staff_id = p_staff;
  end if;
  if other is not null and other is distinct from existing then raise exception 'email in use'; end if;
  if existing is null then
    if p_hash is null then raise exception 'password required'; end if;
    insert into public.staff_logins(restaurant_id, kind, staff_id, email, password_hash, enabled, created_by)
         values (p_restaurant, p_kind, case when p_kind = 'staff' then p_staff end, v_email, p_hash, p_enabled, p_by)
      returning id into existing;
  else
    update public.staff_logins
       set email = v_email, password_hash = coalesce(p_hash, password_hash), enabled = p_enabled,
           failed = case when p_hash is not null then 0 else failed end,
           locked_until = case when p_hash is not null then null else locked_until end,
           updated_at = now()
     where id = existing;
  end if;
  return jsonb_build_object('id', existing);
end $$;

create or replace function public.app_login_delete(p_restaurant uuid, p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.staff_logins where id = p_id and restaurant_id = p_restaurant;
$$;

-- Server-verifiable PINs (keyed MAC with a server secret, so a leaked table cannot be brute-forced).
create or replace function public.app_pin_set(p_restaurant uuid, p_staff uuid, p_mac text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.staff where id = p_staff and restaurant_id = p_restaurant) then raise exception 'staff not found'; end if;
  insert into public.staff_pins(staff_id, restaurant_id, pin_mac) values (p_staff, p_restaurant, p_mac)
  on conflict (staff_id) do update set pin_mac = excluded.pin_mac, failed = 0, locked_until = null, updated_at = now();
end $$;

create or replace function public.app_pin_get(p_restaurant uuid, p_staff uuid)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('pin_mac', p.pin_mac, 'locked', coalesce(p.locked_until > now(), false))
    from public.staff_pins p join public.staff s on s.id = p.staff_id
   where p.staff_id = p_staff and p.restaurant_id = p_restaurant and s.active and not s.deleted;
$$;

create or replace function public.app_pin_mark(p_staff uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update public.staff_pins set failed = 0, locked_until = null where staff_id = p_staff;
  else
    update public.staff_pins
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else locked_until end
     where staff_id = p_staff;
  end if;
end $$;

revoke execute on function public.app_login_find(text) from public, anon, authenticated;
revoke execute on function public.app_login_mark(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.app_login_list(uuid) from public, anon, authenticated;
revoke execute on function public.app_login_save(uuid, text, uuid, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.app_login_delete(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.app_pin_set(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.app_pin_get(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.app_pin_mark(uuid, boolean) from public, anon, authenticated;
