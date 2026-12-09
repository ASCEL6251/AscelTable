-- Fall back to UTC for time zone names PostgreSQL does not know, instead of failing the report.
create or replace function public.app_safe_tz(p_tz text) returns text language sql stable as $$
  select case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz
              when p_tz = 'Asia/Calcutta' then 'Asia/Kolkata' else 'UTC' end
$$;
create or replace function public.app_report(p_restaurant uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb language sql security definer set search_path = public as $$
  with b as (
    select * from public.bills where restaurant_id = p_restaurant and status = 'paid' and not deleted
       and paid_at >= p_from and paid_at < p_to
  ), days as (
    select to_char(paid_at at time zone public.app_safe_tz(p_tz), 'YYYY-MM-DD') as day, count(*) bills, sum(total) total, sum(tax) tax, sum(discount) discount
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

revoke execute on function public.app_report(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
