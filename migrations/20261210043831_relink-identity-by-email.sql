-- The verified email address is the owner's identity. When the Clerk instance changes (for example
-- moving to a new production instance), every user gets a new Clerk ID. Relink members and owned
-- restaurants to the new ID the first time that verified email signs in, so owners keep access.
create or replace function public.app_identity(p_clerk text, p_email text, p_verified boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if p_verified and p_email <> '' then
    for m in select id, restaurant_id from public.members
              where email = lower(p_email) and not deleted
                and ((status = 'invited' and clerk_user_id is null)
                  or (status = 'active' and clerk_user_id is distinct from p_clerk)) loop
      perform public.app_lock(m.restaurant_id);
      update public.members set clerk_user_id = p_clerk, status = 'active', updated_at = now() where id = m.id;
    end loop;
    update public.restaurants set owner_clerk_id = p_clerk
     where owner_email = lower(p_email) and owner_clerk_id is distinct from p_clerk;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('restaurant_id', r.id, 'name', r.name, 'slug', r.slug, 'role', mb.role,
      'onboarded', r.onboarded, 'status', r.status) order by r.created_at)
      from public.members mb join public.restaurants r on r.id = mb.restaurant_id
     where mb.clerk_user_id = p_clerk and mb.status = 'active' and not mb.deleted and r.status <> 'closed'), '[]'::jsonb);
end $$;
