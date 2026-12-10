-- Save a staff member, their PIN and their own sign-in in one transaction, so a person is
-- never half-created (row saved but PIN or sign-in missing) and there is no sync race.
create or replace function public.app_staff_save(
  p_restaurant uuid, p_id uuid, p_name text, p_role text, p_color text, p_active boolean, p_pin_hash text,
  p_mac text, p_login text, p_email text, p_hash text, p_login_enabled boolean, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_login uuid; v_email text := lower(trim(coalesce(p_email, ''))); v_other uuid; v_new boolean;
begin
  perform public.app_lock(p_restaurant);
  if p_role not in ('waiter', 'kitchen', 'cashier', 'manager') then raise exception 'invalid role'; end if;
  if length(trim(p_name)) not between 1 and 80 then raise exception 'invalid name'; end if;
  if p_login not in ('keep', 'set', 'remove') then raise exception 'invalid login action'; end if;

  select restaurant_id into v_owner from public.staff where id = p_id;
  if v_owner is not null and v_owner <> p_restaurant then raise exception 'staff not found'; end if;
  v_new := v_owner is null;
  if v_new and p_mac is null then raise exception 'pin required'; end if;

  if p_login = 'set' then
    select id into v_login from public.staff_logins where staff_id = p_id;
    select id into v_other from public.staff_logins where email = v_email;
    if v_other is not null and v_other is distinct from v_login then raise exception 'email in use'; end if;
    if v_login is null and p_hash is null then raise exception 'password required'; end if;
  end if;

  if v_new then
    insert into public.staff(id, restaurant_id, name, role, color, active, pin_hash, sort, deleted)
    values (p_id, p_restaurant, trim(p_name), p_role, p_color, p_active, coalesce(p_pin_hash, ''), 0, false);
  else
    update public.staff set name = trim(p_name), role = p_role, color = p_color, active = p_active,
           pin_hash = coalesce(p_pin_hash, pin_hash), deleted = false, updated_at = now()
     where id = p_id and restaurant_id = p_restaurant;
  end if;

  if p_mac is not null then
    insert into public.staff_pins(staff_id, restaurant_id, pin_mac) values (p_id, p_restaurant, p_mac)
    on conflict (staff_id) do update set pin_mac = excluded.pin_mac, failed = 0, locked_until = null, updated_at = now();
  end if;

  if p_login = 'set' then
    if v_login is null then
      insert into public.staff_logins(restaurant_id, kind, staff_id, email, password_hash, enabled, created_by)
      values (p_restaurant, 'staff', p_id, v_email, p_hash, p_login_enabled and p_active, p_by) returning id into v_login;
    else
      update public.staff_logins set email = v_email, password_hash = coalesce(p_hash, password_hash),
             enabled = p_login_enabled and p_active,
             failed = case when p_hash is not null then 0 else failed end,
             locked_until = case when p_hash is not null then null else locked_until end, updated_at = now()
       where id = v_login;
    end if;
  elsif p_login = 'remove' then
    delete from public.staff_logins where staff_id = p_id and restaurant_id = p_restaurant;
  elsif not p_active then
    update public.staff_logins set enabled = false, updated_at = now() where staff_id = p_id and restaurant_id = p_restaurant;
  end if;

  return jsonb_build_object('id', p_id, 'created', v_new, 'login_id', v_login);
end $$;
revoke execute on function public.app_staff_save(uuid, uuid, text, text, text, boolean, text, text, text, text, text, boolean, text) from public, anon, authenticated;
