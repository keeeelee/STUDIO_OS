
BEGIN;

-- ==========================================
-- scripts: one current structured script per project
-- ==========================================
CREATE TABLE scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid()
    REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  title text NOT NULL DEFAULT '',
  content jsonb NOT NULL DEFAULT '{"scenes":[]}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT scripts_user_project_unique
    UNIQUE (user_id, project_id),

  CONSTRAINT scripts_user_id_unique
    UNIQUE (user_id, id),

  CONSTRAINT scripts_project_owner_fk
    FOREIGN KEY (user_id, project_id)
    REFERENCES projects (user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT scripts_content_structure_check
    CHECK (
      jsonb_typeof(content) = 'object'
      AND COALESCE(
        jsonb_typeof(content -> 'scenes') = 'array',
        false
      )
    )
);

ALTER TABLE scripts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON scripts TO authenticated;

CREATE POLICY "Users can view own scripts"
  ON scripts FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own scripts"
  ON scripts FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own scripts"
  ON scripts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own scripts"
  ON scripts FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX scripts_user_idx ON scripts(user_id);

-- Automatically update scripts.updated_at
CREATE TRIGGER trg_scripts_updated
  BEFORE UPDATE ON scripts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ==========================================
-- script_versions: immutable script snapshots
-- ==========================================
CREATE TABLE script_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid()
    REFERENCES auth.users(id) ON DELETE CASCADE,
  script_id uuid NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  title text NOT NULL DEFAULT '',
  content jsonb NOT NULL,
  change_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT script_versions_number_unique
    UNIQUE (user_id, script_id, version_number),

  CONSTRAINT script_versions_script_owner_fk
    FOREIGN KEY (user_id, script_id)
    REFERENCES scripts (user_id, id)
    ON DELETE CASCADE,

  CONSTRAINT script_versions_content_structure_check
    CHECK (
      jsonb_typeof(content) = 'object'
      AND COALESCE(
        jsonb_typeof(content -> 'scenes') = 'array',
        false
      )
    )
);

ALTER TABLE script_versions ENABLE ROW LEVEL SECURITY;

-- Versions can be read and inserted, but not edited or deleted directly.
GRANT SELECT, INSERT ON script_versions TO authenticated;

CREATE POLICY "Users can view own script versions"
  ON script_versions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own script versions"
  ON script_versions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX script_versions_history_idx
  ON script_versions(user_id, script_id, version_number DESC);

COMMIT;
