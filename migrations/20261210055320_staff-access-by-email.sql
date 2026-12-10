-- Restaurants where a verified email has its own staff sign-in (set by the owner in Staff).
create or replace function public.app_staff_access(p_email text)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('restaurant_id', r.id, 'restaurant_name', r.name, 'staff_id', s.id, 'staff_name', s.name, 'role', s.role) order by r.name), '[]'::jsonb)
    from public.staff_logins sl
    join public.restaurants r on r.id = sl.restaurant_id and r.status = 'active'
    join public.staff s on s.id = sl.staff_id and s.active and not s.deleted
   where sl.kind = 'staff' and sl.enabled and sl.email = lower(trim(p_email));
$$;
revoke execute on function public.app_staff_access(text) from public, anon, authenticated;
