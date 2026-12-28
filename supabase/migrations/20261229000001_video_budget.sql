begin;
alter table public.profiles add column if not exists video_budget_usd numeric(10,2) not null default 10 check(video_budget_usd between 0 and 999999.99);

create or replace function public.studio_video_budget(p_project uuid default null)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
with costs as (
 select g.project_id, r.created_at, r.status, 0.1575::numeric as amount
 from public.ai_generation_runs r join public.ai_generations g on g.id=r.generation_id and g.user_id=r.user_id
 where r.user_id=auth.uid() and g.modality='video'
 and r.status in ('queued','processing','succeeded')
)
select jsonb_build_object('cap',p.video_budget_usd,
 'used',coalesce(sum(c.amount) filter(where c.status in ('queued','processing') or c.created_at >=
 (date_trunc('month',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')),0),
 'project',coalesce(sum(c.amount) filter(where c.project_id=p_project),0),
 'price',0.1575)
from public.profiles p left join costs c on true where p.id=auth.uid() group by p.video_budget_usd
$$;
revoke execute on function public.studio_video_budget(uuid) from public,anon;
grant execute on function public.studio_video_budget(uuid) to authenticated;

create or replace function public.guard_studio_video_budget()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare b jsonb;
begin
 if new.status <> 'queued' then return new; end if;
 if tg_op='UPDATE' and old.status='queued' then return new; end if;
 if not exists(select 1 from public.ai_generations where id=new.generation_id and user_id=new.user_id and modality='video') then return new; end if;
 if auth.uid() is distinct from new.user_id then raise exception 'Invalid user'; end if;
 perform 1 from public.profiles where id=new.user_id for update;
 b:=public.studio_video_budget(null);
 if b is null or (b->>'used')::numeric+(b->>'price')::numeric > (b->>'cap')::numeric then
   raise exception 'STUDIO_VIDEO_BUDGET_LIMIT';
 end if;
 return new;
end $$;
drop trigger if exists studio_video_budget_check on public.ai_generation_runs;
create trigger studio_video_budget_check before insert or update of status on public.ai_generation_runs
for each row execute function public.guard_studio_video_budget();
commit;
