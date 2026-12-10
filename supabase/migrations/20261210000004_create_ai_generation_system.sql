
-- =========================================================
-- STUDIO OS: AI Generation System
-- Date: 2026-12-10
--
-- Architecture:
--   ai_generations       : generation request
--   ai_generation_runs   : execution / retry history
--   ai_generation_inputs : run-specific reference assets
--   ai_*_details         : modality-specific settings
--   media_assets         : generated / uploaded media files
--   storage_deletion_jobs: asynchronous Storage cleanup queue
--
-- Existing project, script and production data is preserved.
-- =========================================================

-- Ensure script, user and project relationship is enforceable.
ALTER TABLE public.scripts
  ADD CONSTRAINT scripts_user_id_id_project_id_key
  UNIQUE (user_id, id, project_id);
-- ---------------------------------------------------------
-- 1. Generation requests
-- ---------------------------------------------------------

CREATE TABLE public.ai_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  script_id UUID,
  scene_id UUID,
  modality TEXT NOT NULL
    CHECK (modality IN ('image', 'video', 'audio', 'music')),
  title TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, id),

  CONSTRAINT ai_generations_project_owner_fk
    FOREIGN KEY (user_id, project_id)
    REFERENCES public.projects(user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT ai_generations_script_project_fk
  FOREIGN KEY (user_id, script_id, project_id)
  REFERENCES public.scripts(user_id, id, project_id)
  ON DELETE SET NULL (script_id)
);

CREATE INDEX ai_generations_project_idx
  ON public.ai_generations(user_id, project_id);

CREATE INDEX ai_generations_script_idx
  ON public.ai_generations(user_id, script_id);

CREATE INDEX ai_generations_created_idx
  ON public.ai_generations(user_id, created_at DESC);


-- ---------------------------------------------------------
-- 2. Generation execution runs
-- ---------------------------------------------------------

CREATE TABLE public.ai_generation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  generation_id UUID NOT NULL,

  run_number INTEGER NOT NULL CHECK (run_number > 0),

  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL DEFAULT '',

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (
      status IN (
        'pending',
        'queued',
        'processing',
        'succeeded',
        'failed',
        'cancelled'
      )
    ),

  requested_output_count INTEGER NOT NULL DEFAULT 1
    CHECK (requested_output_count BETWEEN 1 AND 100),

  settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  error_message TEXT,

  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, id),
  UNIQUE (user_id, generation_id, run_number),

  CONSTRAINT ai_generation_runs_generation_owner_fk
    FOREIGN KEY (user_id, generation_id)
    REFERENCES public.ai_generations(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX ai_generation_runs_generation_idx
  ON public.ai_generation_runs(user_id, generation_id);

CREATE INDEX ai_generation_runs_status_idx
  ON public.ai_generation_runs(user_id, status);


-- ---------------------------------------------------------
-- 3. Storage deletion queue
-- ---------------------------------------------------------
-- Intentionally has NO project/media foreign keys.
-- Jobs must survive project and media row deletion.

CREATE TABLE public.storage_deletion_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,

  bucket_id TEXT NOT NULL,
  storage_path TEXT NOT NULL,

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed')),

  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,

  UNIQUE (bucket_id, storage_path)
);

CREATE INDEX storage_deletion_jobs_pending_idx
  ON public.storage_deletion_jobs(status, created_at)
  WHERE status IN ('pending', 'failed');


-- ---------------------------------------------------------
-- 4. Media assets
-- ---------------------------------------------------------

CREATE TABLE public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  project_id UUID,
  script_id UUID,
  scene_id UUID,

  source_run_id UUID,

  source_type TEXT NOT NULL DEFAULT 'generated'
  CHECK (
    source_type IN ('generated', 'uploaded', 'imported')
    AND (
      source_type <> 'generated'
      OR source_run_id IS NOT NULL
    )
  ),

  media_type TEXT NOT NULL
    CHECK (media_type IN ('image', 'video', 'audio', 'music', 'other')),

  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',

  bucket_id TEXT NOT NULL DEFAULT 'studio-assets',
  storage_path TEXT NOT NULL,

  mime_type TEXT NOT NULL DEFAULT '',
  file_size BIGINT CHECK (file_size IS NULL OR file_size >= 0),

  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  duration_seconds NUMERIC(12, 3)
    CHECK (duration_seconds IS NULL OR duration_seconds >= 0),

  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,

  asset_status TEXT NOT NULL DEFAULT 'active'
    CHECK (
      asset_status IN ('active', 'archived', 'pending_delete')
    ),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, id),
  UNIQUE (bucket_id, storage_path),
  CONSTRAINT media_assets_script_requires_project
    CHECK (script_id IS NULL OR project_id IS NOT NULL),
  CONSTRAINT media_assets_project_owner_fk
    FOREIGN KEY (user_id, project_id)
    REFERENCES public.projects(user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT media_assets_script_project_fk
  FOREIGN KEY (user_id, script_id, project_id)
  REFERENCES public.scripts(user_id, id, project_id)
  ON DELETE SET NULL (script_id),

  CONSTRAINT media_assets_source_run_owner_fk
  FOREIGN KEY (user_id, source_run_id)
  REFERENCES public.ai_generation_runs(user_id, id)
  ON DELETE CASCADE
);

CREATE INDEX media_assets_project_idx
  ON public.media_assets(user_id, project_id);

CREATE INDEX media_assets_script_idx
  ON public.media_assets(user_id, script_id);

CREATE INDEX media_assets_source_run_idx
  ON public.media_assets(user_id, source_run_id);

CREATE INDEX media_assets_type_idx
  ON public.media_assets(user_id, media_type);

CREATE INDEX media_assets_favorite_idx
  ON public.media_assets(user_id, is_favorite)
  WHERE is_favorite = TRUE;


-- ---------------------------------------------------------
-- 5. Generation input references
-- ---------------------------------------------------------

CREATE TABLE public.ai_generation_inputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  run_id UUID NOT NULL,
  media_asset_id UUID NOT NULL,

  input_role TEXT NOT NULL DEFAULT 'reference',
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ai_generation_inputs_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT ai_generation_inputs_asset_owner_fk
    FOREIGN KEY (user_id, media_asset_id)
    REFERENCES public.media_assets(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX ai_generation_inputs_run_idx
  ON public.ai_generation_inputs(user_id, run_id);

CREATE INDEX ai_generation_inputs_asset_idx
  ON public.ai_generation_inputs(user_id, media_asset_id);


-- ---------------------------------------------------------
-- 6. Modality-specific settings
-- Each detail row belongs to exactly one execution run.
-- ---------------------------------------------------------

CREATE TABLE public.ai_image_details (
  run_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ai_image_details_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.ai_video_details (
  run_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ai_video_details_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.ai_audio_details (
  run_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ai_audio_details_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.ai_music_details (
  run_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ai_music_details_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE
);


-- ---------------------------------------------------------
-- 7. Link media assets to existing production items
-- ---------------------------------------------------------

ALTER TABLE public.production_items
  ADD COLUMN media_asset_id UUID;

ALTER TABLE public.production_items
  ADD CONSTRAINT production_items_media_asset_owner_fk
  FOREIGN KEY (user_id, media_asset_id)
  REFERENCES public.media_assets(user_id, id)
  ON DELETE SET NULL (media_asset_id);

CREATE INDEX production_items_media_asset_idx
  ON public.production_items(media_asset_id)
  WHERE media_asset_id IS NOT NULL;


-- ---------------------------------------------------------
-- 8. Automatically enqueue Storage deletion before
--    a media_assets row is deleted.
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enqueue_media_storage_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.storage_deletion_jobs (
    user_id,
    bucket_id,
    storage_path
  )
  VALUES (
    OLD.user_id,
    OLD.bucket_id,
    OLD.storage_path
  )
  ON CONFLICT (bucket_id, storage_path)
  DO UPDATE SET
    status = 'pending',
    attempts = 0,
    last_error = NULL,
    processed_at = NULL;

  RETURN OLD;
END;
$$;

CREATE TRIGGER enqueue_media_storage_deletion_trigger
BEFORE DELETE ON public.media_assets
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_media_storage_deletion();


-- ---------------------------------------------------------
-- 9. Enable Row Level Security
-- ---------------------------------------------------------

ALTER TABLE public.ai_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_generation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_generation_inputs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_image_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_video_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_audio_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_music_details ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

-- Queue is reserved for trusted server-side processing.
-- No client-side policies are created for this table.
ALTER TABLE public.storage_deletion_jobs ENABLE ROW LEVEL SECURITY;


-- ---------------------------------------------------------
-- 10. Owner-scoped CRUD policies
-- ---------------------------------------------------------

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'ai_generations',
    'ai_generation_runs',
    'ai_generation_inputs',
    'ai_image_details',
    'ai_video_details',
    'ai_audio_details',
    'ai_music_details',
    'media_assets'
  ]
  LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
       FOR SELECT TO authenticated
       USING (auth.uid() = user_id)',
      table_name || '_select_own',
      table_name
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I
       FOR INSERT TO authenticated
       WITH CHECK (auth.uid() = user_id)',
      table_name || '_insert_own',
      table_name
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I
       FOR UPDATE TO authenticated
       USING (auth.uid() = user_id)
       WITH CHECK (auth.uid() = user_id)',
      table_name || '_update_own',
      table_name
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I
       FOR DELETE TO authenticated
       USING (auth.uid() = user_id)',
      table_name || '_delete_own',
      table_name
    );
  END LOOP;
END;
$$;
-- ---------------------------------------------------------
-- 11. Validate modality-specific detail tables
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_ai_generation_detail_modality()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expected_modality TEXT;
  actual_modality TEXT;
BEGIN
  expected_modality := TG_ARGV[0];

  SELECT g.modality
    INTO actual_modality
  FROM public.ai_generation_runs r
  JOIN public.ai_generations g
    ON g.user_id = r.user_id
   AND g.id = r.generation_id
  WHERE r.user_id = NEW.user_id
    AND r.id = NEW.run_id;

  IF actual_modality IS NULL OR actual_modality <> expected_modality THEN
    RAISE EXCEPTION
      'Generation modality mismatch: expected %, got %',
      expected_modality,
      actual_modality;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_image_details_modality_check
BEFORE INSERT OR UPDATE ON public.ai_image_details
FOR EACH ROW
EXECUTE FUNCTION public.validate_ai_generation_detail_modality('image');

CREATE TRIGGER ai_video_details_modality_check
BEFORE INSERT OR UPDATE ON public.ai_video_details
FOR EACH ROW
EXECUTE FUNCTION public.validate_ai_generation_detail_modality('video');

CREATE TRIGGER ai_audio_details_modality_check
BEFORE INSERT OR UPDATE ON public.ai_audio_details
FOR EACH ROW
EXECUTE FUNCTION public.validate_ai_generation_detail_modality('audio');

CREATE TRIGGER ai_music_details_modality_check
BEFORE INSERT OR UPDATE ON public.ai_music_details
FOR EACH ROW
EXECUTE FUNCTION public.validate_ai_generation_detail_modality('music');
-- ---------------------------------------------------------
-- 12. Prevent generation modality changes
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_ai_generation_modality_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.modality IS DISTINCT FROM NEW.modality THEN
    RAISE EXCEPTION
      'Generation modality cannot be changed after creation.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generations_modality_immutable
BEFORE UPDATE OF modality ON public.ai_generations
FOR EACH ROW
EXECUTE FUNCTION public.prevent_ai_generation_modality_change();
-- ---------------------------------------------------------
-- 13. Validate generated media type against generation
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_generated_media_type()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expected_modality TEXT;
  expected_project_id UUID;
BEGIN
  IF NEW.source_type <> 'generated' OR NEW.source_run_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT g.modality, g.project_id
    INTO expected_modality, expected_project_id
  FROM public.ai_generation_runs r
  JOIN public.ai_generations g
    ON g.user_id = r.user_id
   AND g.id = r.generation_id
  WHERE r.user_id = NEW.user_id
    AND r.id = NEW.source_run_id;

  IF expected_modality IS NULL THEN
    RAISE EXCEPTION
      'Source generation run was not found.';
  END IF;

  IF NEW.media_type <> expected_modality THEN
    RAISE EXCEPTION
      'Generated media type mismatch: expected %, got %',
      expected_modality,
      NEW.media_type;
  END IF;

  IF NEW.project_id IS DISTINCT FROM expected_project_id THEN
    RAISE EXCEPTION
      'Generated media asset must belong to the same project as its generation request.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER media_assets_generated_type_check
BEFORE INSERT OR UPDATE OF source_type, source_run_id, media_type, project_id
ON public.media_assets
FOR EACH ROW
EXECUTE FUNCTION public.validate_generated_media_type();
-- ---------------------------------------------------------
-- 14. Validate production item and media asset project
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_production_item_media_asset()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sheet_project_id UUID;
  asset_project_id UUID;
  asset_media_type TEXT;
BEGIN
  IF NEW.media_asset_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT project_id
    INTO sheet_project_id
  FROM public.production_sheets
  WHERE user_id = NEW.user_id
    AND id = NEW.sheet_id;

  SELECT project_id, media_type
    INTO asset_project_id, asset_media_type
  FROM public.media_assets
  WHERE user_id = NEW.user_id
    AND id = NEW.media_asset_id;

  IF sheet_project_id IS NULL
     OR asset_project_id IS DISTINCT FROM sheet_project_id THEN
    RAISE EXCEPTION
      'Production item and media asset must belong to the same project.';
  END IF;

  IF NEW.item_type IN ('image', 'video', 'audio', 'music', 'other')
     AND NEW.item_type <> asset_media_type THEN
    RAISE EXCEPTION
      'Production item type (%) does not match media asset type (%).',
      NEW.item_type,
      asset_media_type;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER production_items_media_asset_project_check
BEFORE INSERT OR UPDATE OF sheet_id, media_asset_id, item_type
ON public.production_items
FOR EACH ROW
EXECUTE FUNCTION public.validate_production_item_media_asset();
-- ---------------------------------------------------------
-- 15. Prevent media asset changes that break production links
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_media_asset_production_links()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  linked_item RECORD;
  linked_project_id UUID;
BEGIN
  IF OLD.project_id IS NOT DISTINCT FROM NEW.project_id
     AND OLD.media_type IS NOT DISTINCT FROM NEW.media_type THEN
    RETURN NEW;
  END IF;

  FOR linked_item IN
    SELECT
      pi.user_id,
      pi.sheet_id,
      pi.item_type
    FROM public.production_items pi
    WHERE pi.user_id = NEW.user_id
      AND pi.media_asset_id = NEW.id
  LOOP
    SELECT ps.project_id
      INTO linked_project_id
    FROM public.production_sheets ps
    WHERE ps.user_id = linked_item.user_id
      AND ps.id = linked_item.sheet_id;

    IF linked_project_id IS NULL
       OR NEW.project_id IS DISTINCT FROM linked_project_id THEN
      RAISE EXCEPTION
        'Cannot change media asset project while linked to a production item.';
    END IF;

    IF linked_item.item_type IN ('image', 'video', 'audio', 'music', 'other')
       AND linked_item.item_type <> NEW.media_type THEN
      RAISE EXCEPTION
        'Cannot change media asset type while linked to an incompatible production item.';
    END IF;
  END LOOP;
  IF OLD.project_id IS DISTINCT FROM NEW.project_id
     AND EXISTS (
       SELECT 1
       FROM public.ai_generation_inputs gi
       JOIN public.ai_generation_runs r
         ON r.user_id = gi.user_id
        AND r.id = gi.run_id
       JOIN public.ai_generations g
         ON g.user_id = r.user_id
        AND g.id = r.generation_id
       WHERE gi.user_id = NEW.user_id
         AND gi.media_asset_id = NEW.id
         AND (
  NEW.project_id IS NULL
  OR g.project_id <> NEW.project_id
)
     )
  THEN
    RAISE EXCEPTION
      'Cannot change media asset project while it is used by generation inputs.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER media_assets_production_links_check
BEFORE UPDATE OF project_id, media_type
ON public.media_assets
FOR EACH ROW
EXECUTE FUNCTION public.validate_media_asset_production_links();
-- ---------------------------------------------------------
-- 16. Prevent production sheet project changes
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_production_sheet_project_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.project_id IS DISTINCT FROM NEW.project_id
     AND EXISTS (
       SELECT 1
       FROM public.production_items pi
       WHERE pi.user_id = OLD.user_id
         AND pi.sheet_id = OLD.id
         AND pi.media_asset_id IS NOT NULL
     )
  THEN
    RAISE EXCEPTION
      'Cannot change production sheet project while media assets are linked.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER production_sheets_project_immutable_with_assets
BEFORE UPDATE OF project_id
ON public.production_sheets
FOR EACH ROW
EXECUTE FUNCTION public.prevent_production_sheet_project_change();
-- ---------------------------------------------------------
-- 17. Validate generation input asset project
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_generation_input_project()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  generation_project_id UUID;
  asset_project_id UUID;
BEGIN
  SELECT g.project_id
    INTO generation_project_id
  FROM public.ai_generation_runs r
  JOIN public.ai_generations g
    ON g.user_id = r.user_id
   AND g.id = r.generation_id
  WHERE r.user_id = NEW.user_id
    AND r.id = NEW.run_id;

  SELECT project_id
    INTO asset_project_id
  FROM public.media_assets
  WHERE user_id = NEW.user_id
    AND id = NEW.media_asset_id;

  IF generation_project_id IS NULL THEN
    RAISE EXCEPTION 'Generation run was not found.';
  END IF;

  IF asset_project_id IS NOT NULL
     AND asset_project_id <> generation_project_id THEN
    RAISE EXCEPTION
      'Generation input asset must belong to the same project or be a global asset.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generation_inputs_project_check
BEFORE INSERT OR UPDATE OF run_id, media_asset_id
ON public.ai_generation_inputs
FOR EACH ROW
EXECUTE FUNCTION public.validate_generation_input_project();
-- ---------------------------------------------------------
-- 18. Prevent Storage object path changes
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_media_storage_path_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.bucket_id IS DISTINCT FROM NEW.bucket_id
     OR OLD.storage_path IS DISTINCT FROM NEW.storage_path
  THEN
    RAISE EXCEPTION
      'Storage object path is immutable. Create a new media asset instead.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER media_assets_storage_path_immutable
BEFORE UPDATE OF bucket_id, storage_path
ON public.media_assets
FOR EACH ROW
EXECUTE FUNCTION public.prevent_media_storage_path_change();
-- ---------------------------------------------------------
-- 19. Prevent generation project changes
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_ai_generation_project_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.project_id IS DISTINCT FROM NEW.project_id THEN
    RAISE EXCEPTION
      'Generation project cannot be changed after creation.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generations_project_immutable
BEFORE UPDATE OF project_id
ON public.ai_generations
FOR EACH ROW
EXECUTE FUNCTION public.prevent_ai_generation_project_change();
-- ---------------------------------------------------------
-- 20. Prevent reuse of previously deleted Storage paths
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_deleted_storage_path_reuse()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.storage_deletion_jobs
    WHERE bucket_id = NEW.bucket_id
      AND storage_path = NEW.storage_path
  ) THEN
    RAISE EXCEPTION
      'This Storage path has a deletion history. Use a new unique path.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER media_assets_prevent_deleted_path_reuse
BEFORE INSERT ON public.media_assets
FOR EACH ROW
EXECUTE FUNCTION public.prevent_deleted_storage_path_reuse();