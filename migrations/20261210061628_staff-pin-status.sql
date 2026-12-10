-- Which staff in a restaurant have a server-checked PIN (never returns the PIN).
create or replace function public.app_pin_status(p_restaurant uuid)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(p.staff_id), '[]'::jsonb) from public.staff_pins p where p.restaurant_id = p_restaurant;
$$;
revoke execute on function public.app_pin_status(uuid) from public, anon, authenticated;
