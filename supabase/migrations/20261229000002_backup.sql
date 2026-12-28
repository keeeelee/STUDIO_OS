begin;
create or replace function public.studio_backup_tables_v1()
returns text[] language sql immutable security invoker set search_path=pg_catalog as $$
 select array['profiles','ips','projects','scripts','script_versions','production_sheets',
 'ai_generations','ai_generation_runs','ai_image_details','ai_video_details','ai_audio_details',
 'ai_music_details','media_assets','characters','production_items','ai_generation_inputs',
 'ai_generation_outputs','prompts','trends','trend_analyses','performance_records']::text[]
$$;

create or replace function public.studio_snapshot_v1()
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare
 u uuid:=auth.uid(); t text; owner_col text; rows_json jsonb;
 payload jsonb:='{}'; counts jsonb:='{}';
begin
 if u is null then raise exception 'Login required'; end if;
 foreach t in array public.studio_backup_tables_v1() loop
  owner_col:=case when t='profiles' then 'id' else 'user_id' end;
  execute format('select coalesce(jsonb_agg(to_jsonb(a)),''[]''::jsonb) from public.%I a where a.%I=$1',t,owner_col)
    into rows_json using u;
  payload:=payload||jsonb_build_object(t,rows_json);
  counts:=counts||jsonb_build_object(t,jsonb_array_length(rows_json));
 end loop;
 return jsonb_build_object('format','studio-os-v1','owner',u,'exported_at',now(),'tables',payload,'counts',counts);
end $$;

create or replace function public.studio_restore_v1(doc jsonb, apply_changes boolean default false)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
 u uuid:=auth.uid(); t text; owner_col text; pk text; batch jsonb;
 n bigint; result jsonb:='{}'; bad boolean; clause text;
begin
 if u is null or doc->>'owner' is distinct from u::text or doc->>'format' is distinct from 'studio-os-v1'
 then raise exception 'Invalid account or backup format'; end if;
 foreach t in array public.studio_backup_tables_v1() loop
  batch:=doc->'tables'->t;
  if jsonb_typeof(batch) is distinct from 'array' or jsonb_array_length(batch) is distinct from (doc->'counts'->>t)::integer
  then raise exception 'Invalid backup table %',t; end if;
  owner_col:=case when t='profiles' then 'id' else 'user_id' end;
  pk:=case when t in ('ai_image_details','ai_video_details','ai_audio_details','ai_music_details') then 'run_id' else 'id' end;
  select exists(select 1 from jsonb_array_elements(batch) r where r->>owner_col is distinct from u::text or r->>pk is null)
    into bad;
  if bad then raise exception 'Invalid owner or key in %',t; end if;
  if t='ai_generation_runs' then
   select coalesce(jsonb_agg(case when r->>'status' in ('pending','queued','processing')
    then r||jsonb_build_object('status','cancelled','settings','{}'::jsonb,'completed_at',now())
    else r end),'[]'::jsonb) into batch from jsonb_array_elements(batch) r;
  end if;
  clause:=format(' from jsonb_populate_recordset(null::public.%I,$1) a where not exists (select 1 from public.%I b where b.%I=a.%I)',t,t,pk,pk);
  if apply_changes then
   execute format('insert into public.%I select a.*',t)||clause using batch;
   get diagnostics n=row_count;
  else
   execute 'select count(*)'||clause into n using batch;
  end if;
  result:=result||jsonb_build_object(t,n);
 end loop;
 return result;
end $$;
revoke execute on function public.studio_backup_tables_v1(), public.studio_snapshot_v1(), public.studio_restore_v1(jsonb,boolean) from public,anon;
grant execute on function public.studio_backup_tables_v1(), public.studio_snapshot_v1(), public.studio_restore_v1(jsonb,boolean) to authenticated;
commit;
