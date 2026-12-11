-- Production hardening: nothing in public is callable with the anon/authenticated keys.
-- Only the Worker (project API key) talks to the database.
revoke execute on function public.app_guard_guest_request() from public, anon, authenticated;
revoke execute on function public.app_safe_tz(text) from public, anon, authenticated;
-- Functions and tables created later start closed too.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
-- The http extension can make outbound requests from the database: never callable by client roles.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_depend d on d.objid = p.oid and d.deptype = 'e'
           join pg_extension e on e.oid = d.refobjid where e.extname = 'http' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
