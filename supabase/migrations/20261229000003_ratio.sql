alter table public.projects add column if not exists aspect_ratio text default '1:1' check (aspect_ratio in ('1:1','16:9','9:16'));
