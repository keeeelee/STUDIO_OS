
/*
  STUDIO OS
  Migration: Enforce Cross-Owner Referential Integrity

  Purpose:
  Prevent records owned by one user from referencing
  parent records owned by another user.

  PostgreSQL 17+
*/

BEGIN;

-- 1. Add composite unique constraints to parent tables

ALTER TABLE public.ips
ADD CONSTRAINT ips_user_id_id_key
UNIQUE (user_id, id);

ALTER TABLE public.trends
ADD CONSTRAINT trends_user_id_id_key
UNIQUE (user_id, id);

ALTER TABLE public.projects
ADD CONSTRAINT projects_user_id_id_key
UNIQUE (user_id, id);


-- 2. characters -> ips

ALTER TABLE public.characters
DROP CONSTRAINT characters_ip_id_fkey;

ALTER TABLE public.characters
ADD CONSTRAINT characters_user_ip_fkey
FOREIGN KEY (user_id, ip_id)
REFERENCES public.ips (user_id, id)
ON DELETE CASCADE;


-- 3. prompts -> ips
-- Preserve existing behavior:
-- When an IP is deleted, only ip_id becomes NULL.

ALTER TABLE public.prompts
DROP CONSTRAINT prompts_ip_id_fkey;

ALTER TABLE public.prompts
ADD CONSTRAINT prompts_user_ip_fkey
FOREIGN KEY (user_id, ip_id)
REFERENCES public.ips (user_id, id)
ON DELETE SET NULL (ip_id);


-- 4. projects -> ips
-- Preserve existing behavior:
-- When an IP is deleted, only ip_id becomes NULL.

ALTER TABLE public.projects
DROP CONSTRAINT projects_ip_id_fkey;

ALTER TABLE public.projects
ADD CONSTRAINT projects_user_ip_fkey
FOREIGN KEY (user_id, ip_id)
REFERENCES public.ips (user_id, id)
ON DELETE SET NULL (ip_id);


-- 5. trend_analyses -> trends

ALTER TABLE public.trend_analyses
DROP CONSTRAINT trend_analyses_trend_id_fkey;

ALTER TABLE public.trend_analyses
ADD CONSTRAINT trend_analyses_user_trend_fkey
FOREIGN KEY (user_id, trend_id)
REFERENCES public.trends (user_id, id)
ON DELETE CASCADE;


-- 6. performance_records -> projects

ALTER TABLE public.performance_records
DROP CONSTRAINT performance_records_project_id_fkey;

ALTER TABLE public.performance_records
ADD CONSTRAINT performance_records_user_project_fkey
FOREIGN KEY (user_id, project_id)
REFERENCES public.projects (user_id, id)
ON DELETE CASCADE;

-- 7. Add composite indexes for foreign key lookups

CREATE INDEX characters_user_ip_idx
ON public.characters (user_id, ip_id);

CREATE INDEX prompts_user_ip_idx
ON public.prompts (user_id, ip_id);

CREATE INDEX projects_user_ip_idx
ON public.projects (user_id, ip_id);

CREATE INDEX trend_analyses_user_trend_idx
ON public.trend_analyses (user_id, trend_id);

CREATE INDEX performance_records_user_project_idx
ON public.performance_records (user_id, project_id);

COMMIT;
