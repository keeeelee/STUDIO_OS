-- Atomically claim one pending AI generation run for the authenticated user.
-- Uses SECURITY INVOKER so existing table grants and RLS policies remain effective.

CREATE OR REPLACE FUNCTION public.claim_next_ai_generation_run()
RETURNS SETOF public.ai_generation_runs
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  WITH candidate AS (
    SELECT r.id
    FROM public.ai_generation_runs AS r
    WHERE r.user_id = (SELECT auth.uid())
      AND r.status IN ('pending', 'queued')
    ORDER BY r.created_at ASC, r.id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.ai_generation_runs AS r
  SET
    status = 'processing',
    started_at = NOW(),
    completed_at = NULL,
    error_message = NULL,
    updated_at = NOW()
  FROM candidate AS c
  WHERE r.id = c.id
    AND r.user_id = (SELECT auth.uid())
  RETURNING r.*;
$function$;

REVOKE ALL
ON FUNCTION public.claim_next_ai_generation_run()
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.claim_next_ai_generation_run()
TO authenticated;
