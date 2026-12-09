-- Partial updates: INSERT ... ON CONFLICT checks NOT NULL on the proposed row before resolving the
-- conflict, so a patch with only changed columns failed. Update existing rows column by column instead.
create or replace function public.app_apply_ops(p_restaurant uuid, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  op jsonb; ent record; rec jsonb; collist text; setlist text; owner_id uuid; found_row boolean;
  acked jsonb := '[]'::jsonb; rejected jsonb := '[]'::jsonb; v_op uuid; v_id uuid;
begin
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 500 then
    raise exception 'ops must be an array of at most 500 operations';
  end if;
  perform public.app_lock(p_restaurant);
  for op in select value from jsonb_array_elements(p_ops) loop
    begin
      v_op := (op->>'op_id')::uuid;
      if v_op is null then raise exception 'missing op_id'; end if;
      if exists (select 1 from public.applied_ops a where a.op_id = v_op) then
        acked := acked || to_jsonb(v_op::text);
        continue;
      end if;
      select * into ent from public.app_entity(op->>'entity');
      if ent.tbl is null then raise exception 'unknown entity'; end if;
      rec := op->'row';
      if jsonb_typeof(rec) <> 'object' or (rec->>'id') is null then raise exception 'row needs an id'; end if;
      v_id := (rec->>'id')::uuid;

      select string_agg(quote_ident(c), ',' order by o),
             string_agg(format('%1$I = r.%1$I', c), ',' order by o) filter (where c <> 'id')
        into collist, setlist
        from unnest(ent.cols) with ordinality u(c, o)
       where rec ? c;

      execute format('select restaurant_id from public.%I where id = $1', ent.tbl) into owner_id using v_id;
      found_row := owner_id is not null;
      if found_row and owner_id <> p_restaurant then raise exception 'record belongs to another workspace'; end if;

      if not found_row then
        execute format('insert into public.%1$I (restaurant_id,%2$s) select $2,%2$s from jsonb_populate_record(null::public.%1$I, $1)', ent.tbl, collist)
          using rec, p_restaurant;
      elsif not ent.insert_only and setlist is not null then
        execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $1) r where t.id = $3 and t.restaurant_id = $2', ent.tbl, setlist)
          using rec, p_restaurant, v_id;
      end if;
      insert into public.applied_ops(op_id, restaurant_id) values (v_op, p_restaurant);
      acked := acked || to_jsonb(v_op::text);
    exception when others then
      rejected := rejected || jsonb_build_object('op_id', op->>'op_id', 'error', left(sqlerrm, 200));
    end;
  end loop;
  return jsonb_build_object('acked', acked, 'rejected', rejected);
end $$;
revoke execute on function public.app_apply_ops(uuid, jsonb) from public, anon, authenticated;
