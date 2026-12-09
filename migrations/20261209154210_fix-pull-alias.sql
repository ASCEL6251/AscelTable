-- fixtures has a column named x, so the row alias x made to_jsonb(x) read that column. Use rw.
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
