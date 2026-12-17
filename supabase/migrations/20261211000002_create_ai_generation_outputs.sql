-- AI generation outputs
-- Stores durable output candidates separately from registered media assets.

CREATE TABLE public.ai_generation_outputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL,
  run_id UUID NOT NULL,

  output_index INTEGER NOT NULL CHECK (output_index > 0),

  output_type TEXT NOT NULL
    CHECK (output_type IN ('image', 'video', 'audio', 'music')),

  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'failed')),

  is_selected BOOLEAN NOT NULL DEFAULT FALSE,

  file_name TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT '',
  file_size BIGINT CHECK (file_size IS NULL OR file_size >= 0),

  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  duration_seconds NUMERIC(12, 3)
    CHECK (duration_seconds IS NULL OR duration_seconds >= 0),

  bucket_id TEXT,
  storage_path TEXT,

  media_asset_id UUID,

  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  error_message TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, id),
  UNIQUE (user_id, run_id, output_index),

  CONSTRAINT ai_generation_outputs_run_owner_fk
    FOREIGN KEY (user_id, run_id)
    REFERENCES public.ai_generation_runs(user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT ai_generation_outputs_media_asset_owner_fk
    FOREIGN KEY (user_id, media_asset_id)
    REFERENCES public.media_assets(user_id, id)
    ON DELETE SET NULL (media_asset_id),

  CONSTRAINT ai_generation_outputs_storage_pair_check
    CHECK (
      (bucket_id IS NULL AND storage_path IS NULL)
      OR
      (bucket_id IS NOT NULL AND storage_path IS NOT NULL)
    ),

  CONSTRAINT ai_generation_outputs_status_bucket_check
    CHECK (
      (status = 'available' AND bucket_id IS NOT NULL)
      OR
      (status = 'failed' AND bucket_id IS NULL)
    ),

  CONSTRAINT ai_generation_outputs_failed_selection_check
    CHECK (status <> 'failed' OR is_selected = FALSE)
);

CREATE INDEX ai_generation_outputs_run_idx
  ON public.ai_generation_outputs(user_id, run_id, output_index);

CREATE INDEX ai_generation_outputs_selected_idx
  ON public.ai_generation_outputs(user_id, run_id)
  WHERE is_selected = TRUE;

CREATE UNIQUE INDEX ai_generation_outputs_media_asset_unique_idx
  ON public.ai_generation_outputs(user_id, media_asset_id)
  WHERE media_asset_id IS NOT NULL;

-- Validate output modality and linked media asset ownership/source.
CREATE OR REPLACE FUNCTION public.validate_ai_generation_output()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expected_modality TEXT;
  expected_output_count INTEGER;
  asset_run_id UUID;
  asset_media_type TEXT;
  asset_source_type TEXT;
BEGIN
  SELECT g.modality, r.requested_output_count
    INTO expected_modality, expected_output_count
  FROM public.ai_generation_runs r
  JOIN public.ai_generations g
    ON g.user_id = r.user_id
   AND g.id = r.generation_id
  WHERE r.user_id = NEW.user_id
    AND r.id = NEW.run_id;

  IF expected_modality IS NULL THEN
    RAISE EXCEPTION 'Generation run was not found.';
  END IF;

  IF NEW.output_type <> expected_modality THEN
    RAISE EXCEPTION
      'Generation output type mismatch: expected %, got %',
      expected_modality,
      NEW.output_type;
  END IF;

  IF NEW.output_index > expected_output_count THEN
    RAISE EXCEPTION
      'Output index exceeds requested output count (%).',
      expected_output_count;
  END IF;

  IF NEW.media_asset_id IS NOT NULL THEN
    SELECT source_run_id, media_type, source_type
      INTO asset_run_id, asset_media_type, asset_source_type
    FROM public.media_assets
    WHERE user_id = NEW.user_id
      AND id = NEW.media_asset_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Linked media asset was not found.';
    END IF;

    IF asset_source_type <> 'generated'
       OR asset_run_id IS DISTINCT FROM NEW.run_id
       OR asset_media_type <> NEW.output_type THEN
      RAISE EXCEPTION
        'Linked media asset must be generated from the same run and output type.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generation_outputs_validate
BEFORE INSERT OR UPDATE OF user_id, run_id, output_type, output_index, media_asset_id
ON public.ai_generation_outputs
FOR EACH ROW
EXECUTE FUNCTION public.validate_ai_generation_output();

ALTER TABLE public.ai_generation_outputs ENABLE ROW LEVEL SECURITY;

CREATE POLICY ai_generation_outputs_select_own
  ON public.ai_generation_outputs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY ai_generation_outputs_insert_own
  ON public.ai_generation_outputs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY ai_generation_outputs_update_own
  ON public.ai_generation_outputs
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY ai_generation_outputs_delete_own
  ON public.ai_generation_outputs
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);


