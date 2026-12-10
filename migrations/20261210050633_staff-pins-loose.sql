-- A PIN can be stored before the new staff row has synced; ownership is the restaurant id, never overwritten.
alter table public.staff_pins drop constraint if exists staff_pins_staff_id_fkey;

create or replace function public.app_pin_set(p_restaurant uuid, p_staff uuid, p_mac text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.staff where id = p_staff and restaurant_id <> p_restaurant) then raise exception 'staff not found'; end if;
  insert into public.staff_pins(staff_id, restaurant_id, pin_mac) values (p_staff, p_restaurant, p_mac)
  on conflict (staff_id) do update set pin_mac = excluded.pin_mac, failed = 0, locked_until = null, updated_at = now()
   where public.staff_pins.restaurant_id = excluded.restaurant_id;
end $$;

create or replace function public.app_pin_get(p_restaurant uuid, p_staff uuid)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('pin_mac', p.pin_mac, 'locked', coalesce(p.locked_until > now(), false))
    from public.staff_pins p join public.staff s on s.id = p.staff_id and s.restaurant_id = p.restaurant_id
   where p.staff_id = p_staff and p.restaurant_id = p_restaurant and s.active and not s.deleted;
$$;
revoke execute on function public.app_pin_set(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.app_pin_get(uuid, uuid) from public, anon, authenticated;
