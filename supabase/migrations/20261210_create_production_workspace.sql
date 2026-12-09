
BEGIN;

CREATE TABLE public.production_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  locations jsonb NOT NULL DEFAULT '[]'::jsonb,
  schedule jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT production_sheets_project_unique
    UNIQUE (user_id, project_id),
CONSTRAINT production_sheets_user_id_id_key
  UNIQUE (user_id, id),
  CONSTRAINT production_sheets_project_owner_fk
    FOREIGN KEY (user_id, project_id)
    REFERENCES public.projects(user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT production_sheets_locations_array
    CHECK (jsonb_typeof(locations) = 'array'),

  CONSTRAINT production_sheets_schedule_array
    CHECK (jsonb_typeof(schedule) = 'array')
);

CREATE TABLE public.production_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sheet_id uuid NOT NULL,
  item_type text NOT NULL DEFAULT 'prop',
  name text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  memo text NOT NULL DEFAULT '',
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT production_items_type_check
    CHECK (item_type IN ('prop', 'equipment', 'other')),

  CONSTRAINT production_items_quantity_check
    CHECK (quantity > 0),

  CONSTRAINT production_items_sheet_owner_fk
    FOREIGN KEY (user_id, sheet_id)
    REFERENCES public.production_sheets(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX production_sheets_project_idx
  ON public.production_sheets(user_id, project_id);

CREATE INDEX production_items_sheet_idx
  ON public.production_items(user_id, sheet_id);

ALTER TABLE public.production_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can select own production sheets"
ON public.production_sheets
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own production sheets"
ON public.production_sheets
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own production sheets"
ON public.production_sheets
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own production sheets"
ON public.production_sheets
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can select own production items"
ON public.production_items
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own production items"
ON public.production_items
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own production items"
ON public.production_items
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own production items"
ON public.production_items
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

CREATE TRIGGER trg_production_sheets_updated
BEFORE UPDATE ON public.production_sheets
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_production_items_updated
BEFORE UPDATE ON public.production_items
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMIT;
