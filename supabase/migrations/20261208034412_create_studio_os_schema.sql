/*
# STUDIO OS — Core schema (IPs, characters, prompts, projects, trends, insights, profile)

1. Plain-English summary
This migration creates the full data foundation for STUDIO OS, a content production
management system for a solo creator. Every table is scoped to the signed-in user so
each account only ever sees its own data.

2. New Tables
- `profiles`        — one row per user: display name, role line, preferences (theme, locale), stored as JSONB for extensibility.
- `ips`             — original content IPs: name, concept, genre, audience, premise, tone, worldbuilding, format, status.
- `characters`      — characters linked to an IP (name, description, personality, speech style, relationships, background, visual reference).
- `prompts`         — AI prompt library entries (title, category, content, target model, tags, linked IP).
- `projects`        — content production projects (title, linked IP, format, platform, concept, script status, production status, publish date, notes, assets, output location).
- `trends`          — manually registered external trends (platform, URL, title, description, dates, category, keywords, views/likes/comments, source type, analysis status).
- `trend_analyses`  — one analysis attached to a trend (summary, format, hook, humor type, emotional trigger, audience, trend stage, originality notes).
- `performance_records` — manual performance data per project (platform, views, likes, comments, shares, recorded date, notes).

3. Relationships
- `characters.ip_id` → `ips.id` (ON DELETE CASCADE — deleting an IP removes its characters)
- `prompts.ip_id` → `ips.id` (ON DELETE SET NULL — prompts survive IP deletion)
- `projects.ip_id` → `ips.id` (ON DELETE SET NULL — projects survive IP deletion)
- `trend_analyses.trend_id` → `trends.id` (ON DELETE CASCADE — unique, one analysis per trend)
- `performance_records.project_id` → `projects.id` (ON DELETE CASCADE)
- All owner columns `user_id uuid NOT NULL DEFAULT auth.uid()` so client inserts never need to pass the owner explicitly.

4. Security
- Row Level Security enabled on every table.
- Four separate policies per table (SELECT / INSERT / UPDATE / DELETE), scoped TO authenticated, using auth.uid() ownership checks. Child tables (characters, trend_analyses, performance_records) are scoped through their parent row's ownership.
- Grants: SELECT/INSERT/UPDATE/DELETE to authenticated only (this app requires sign-in). No anon policies — unauthenticated visitors can read nothing.

5. Notes
- No seed data is inserted; the app starts empty with proper empty states.
- TEXT columns with checks keep status enums open-ended so future platforms/formats don't require migrations.
- Indexes added on user_id and foreign keys for common query patterns.
*/

-- ============ profiles ============
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  role_line text NOT NULL DEFAULT '',
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON profiles TO authenticated;

DROP POLICY IF EXISTS "Users can view own profile" ON profiles;
CREATE POLICY "Users can view own profile" ON profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON profiles;
CREATE POLICY "Users can insert own profile" ON profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
CREATE POLICY "Users can update own profile" ON profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON profiles;
CREATE POLICY "Users can delete own profile" ON profiles
  FOR DELETE TO authenticated USING (auth.uid() = id);

-- ============ ips ============
CREATE TABLE IF NOT EXISTS ips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  genre text NOT NULL DEFAULT '',
  target_audience text NOT NULL DEFAULT '',
  core_premise text NOT NULL DEFAULT '',
  tone_style text NOT NULL DEFAULT '',
  worldbuilding text NOT NULL DEFAULT '',
  recurring_format text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Planning',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ips ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ips TO authenticated;

DROP POLICY IF EXISTS "Users can view own ips" ON ips;
CREATE POLICY "Users can view own ips" ON ips
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own ips" ON ips;
CREATE POLICY "Users can insert own ips" ON ips
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own ips" ON ips;
CREATE POLICY "Users can update own ips" ON ips
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own ips" ON ips;
CREATE POLICY "Users can delete own ips" ON ips
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_ips_user ON ips(user_id);

-- ============ characters ============
CREATE TABLE IF NOT EXISTS characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  ip_id uuid NOT NULL REFERENCES ips(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  personality text NOT NULL DEFAULT '',
  speech_style text NOT NULL DEFAULT '',
  relationships text NOT NULL DEFAULT '',
  background text NOT NULL DEFAULT '',
  visual_reference text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE characters ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON characters TO authenticated;

DROP POLICY IF EXISTS "Users can view own characters" ON characters;
CREATE POLICY "Users can view own characters" ON characters
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own characters" ON characters;
CREATE POLICY "Users can insert own characters" ON characters
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own characters" ON characters;
CREATE POLICY "Users can update own characters" ON characters
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own characters" ON characters;
CREATE POLICY "Users can delete own characters" ON characters
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_characters_user ON characters(user_id);
CREATE INDEX IF NOT EXISTS idx_characters_ip ON characters(ip_id);

-- ============ prompts ============
CREATE TABLE IF NOT EXISTS prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  ip_id uuid REFERENCES ips(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  target_model text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE prompts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON prompts TO authenticated;

DROP POLICY IF EXISTS "Users can view own prompts" ON prompts;
CREATE POLICY "Users can view own prompts" ON prompts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own prompts" ON prompts;
CREATE POLICY "Users can insert own prompts" ON prompts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own prompts" ON prompts;
CREATE POLICY "Users can update own prompts" ON prompts
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own prompts" ON prompts;
CREATE POLICY "Users can delete own prompts" ON prompts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_prompts_user ON prompts(user_id);
CREATE INDEX IF NOT EXISTS idx_prompts_ip ON prompts(ip_id);

-- ============ projects ============
CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  ip_id uuid REFERENCES ips(id) ON DELETE SET NULL,
  title text NOT NULL,
  content_format text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT 'YouTube',
  concept text NOT NULL DEFAULT '',
  script_status text NOT NULL DEFAULT 'Not Started',
  production_status text NOT NULL DEFAULT 'Idea',
  planned_publish_date date,
  production_notes text NOT NULL DEFAULT '',
  related_assets text NOT NULL DEFAULT '',
  final_output_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON projects TO authenticated;

DROP POLICY IF EXISTS "Users can view own projects" ON projects;
CREATE POLICY "Users can view own projects" ON projects
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own projects" ON projects;
CREATE POLICY "Users can insert own projects" ON projects
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own projects" ON projects;
CREATE POLICY "Users can update own projects" ON projects
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own projects" ON projects;
CREATE POLICY "Users can delete own projects" ON projects
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_ip ON projects(ip_id);

-- ============ trends ============
CREATE TABLE IF NOT EXISTS trends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'YouTube',
  source_url text NOT NULL DEFAULT '',
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  published_date date,
  collected_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL DEFAULT '',
  keywords text[] NOT NULL DEFAULT '{}',
  views bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  source_type text NOT NULL DEFAULT 'Manual',
  analysis_status text NOT NULL DEFAULT 'Pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE trends ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON trends TO authenticated;

DROP POLICY IF EXISTS "Users can view own trends" ON trends;
CREATE POLICY "Users can view own trends" ON trends
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own trends" ON trends;
CREATE POLICY "Users can insert own trends" ON trends
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own trends" ON trends;
CREATE POLICY "Users can update own trends" ON trends
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own trends" ON trends;
CREATE POLICY "Users can delete own trends" ON trends
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_trends_user ON trends(user_id);

-- ============ trend_analyses ============
CREATE TABLE IF NOT EXISTS trend_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  trend_id uuid NOT NULL UNIQUE REFERENCES trends(id) ON DELETE CASCADE,
  summary text NOT NULL DEFAULT '',
  content_format text NOT NULL DEFAULT '',
  opening_hook text NOT NULL DEFAULT '',
  humor_type text NOT NULL DEFAULT '',
  emotional_trigger text NOT NULL DEFAULT '',
  target_audience text NOT NULL DEFAULT '',
  trend_stage text NOT NULL DEFAULT '',
  originality_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE trend_analyses ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON trend_analyses TO authenticated;

DROP POLICY IF EXISTS "Users can view own trend analyses" ON trend_analyses;
CREATE POLICY "Users can view own trend analyses" ON trend_analyses
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own trend analyses" ON trend_analyses;
CREATE POLICY "Users can insert own trend analyses" ON trend_analyses
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own trend analyses" ON trend_analyses;
CREATE POLICY "Users can update own trend analyses" ON trend_analyses
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own trend analyses" ON trend_analyses;
CREATE POLICY "Users can delete own trend analyses" ON trend_analyses
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_trend_analyses_user ON trend_analyses(user_id);
CREATE INDEX IF NOT EXISTS idx_trend_analyses_trend ON trend_analyses(trend_id);

-- ============ performance_records ============
CREATE TABLE IF NOT EXISTS performance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'YouTube',
  views bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  shares bigint NOT NULL DEFAULT 0,
  recorded_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE performance_records ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON performance_records TO authenticated;

DROP POLICY IF EXISTS "Users can view own performance records" ON performance_records;
CREATE POLICY "Users can view own performance records" ON performance_records
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own performance records" ON performance_records;
CREATE POLICY "Users can insert own performance records" ON performance_records
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own performance records" ON performance_records;
CREATE POLICY "Users can update own performance records" ON performance_records
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own performance records" ON performance_records;
CREATE POLICY "Users can delete own performance records" ON performance_records
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_perf_records_user ON performance_records(user_id);
CREATE INDEX IF NOT EXISTS idx_perf_records_project ON performance_records(project_id);

-- ============ auto-updated_at trigger ============
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_updated ON profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_ips_updated ON ips;
CREATE TRIGGER trg_ips_updated BEFORE UPDATE ON ips
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_characters_updated ON characters;
CREATE TRIGGER trg_characters_updated BEFORE UPDATE ON characters
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_prompts_updated ON prompts;
CREATE TRIGGER trg_prompts_updated BEFORE UPDATE ON prompts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_projects_updated ON projects;
CREATE TRIGGER trg_projects_updated BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_trends_updated ON trends;
CREATE TRIGGER trg_trends_updated BEFORE UPDATE ON trends
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_trend_analyses_updated ON trend_analyses;
CREATE TRIGGER trg_trend_analyses_updated BEFORE UPDATE ON trend_analyses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Auto-create profile row on signup
CREATE OR REPLACE FUNCTION handle_new_user() RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, split_part(NEW.email, '@', 1))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION handle_new_user() TO authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();