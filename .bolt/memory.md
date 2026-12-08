# Project memory

## Product intent & audience

- **STUDIO OS**: web OS for a one-person AI-assisted content studio; centralizes IP assets, characters, prompts, content production, trend intelligence, and performance insights.
- Primary UI language: Korean; "STUDIO OS" and technical terms in English.
- Shipped: auth + persistent CRUD across all modules; dashboard, IP Library, Characters, Prompt Library, Content Production (list + kanban, 8-stage workflow), Trend Intelligence (manual registration + analysis), Insights (manual entry, real data only), Settings (profile, JSON export, logout).

## Brand personality & voice

- Professional creative production system: minimal, sophisticated, restrained.
- Korean copy; concise and functional tone. No fake analytics or overstated claims about integrations.

## Visual design & UX direction

- Dark theme: charcoal/deep gray backgrounds, muted accents, subtle borders.
- Clear typographic hierarchy; clean cards, tables, charts, sidebar navigation.
- Avoid gradients, neon colors, excessive animations. Desktop-first, responsive.
- Standard states: loading, empty, success, error; forms validated; Korean error toasts.
- Production pipeline offers kanban + list toggle.

## Decisions, constraints & rationale

- Stack: Vite + React + TypeScript, Tailwind, lucide-react icons, `@/` path alias (per `.bolt/prompt`).
- Supabase auth + Postgres, user-scoped data (RLS per user); schema in single migration.
- DB tables (8 user-owned): `profiles`, `ips`, `projects`, `characters`, `prompts`, `trends`, `trend_analyses`, `performance_records`. FKs: `characters.ip_id`, `prompts.ip_id`, `projects.ip_id`, `trend_analyses.trend_id` (1 per trend), `performance_records.project_id`; user-owned via `user_id`.
- JSON export verified: covers all 8 tables, preserves original UUIDs and all FK relationships; each query has explicit user-ID filter beyond RLS.
- **Restore investigation (inspection-only, no changes made): no JSON import/restore exists in the app**; exported JSON structure is sufficient in principle (full columns, UUID/FK preserved), but duplicate-handling and UUID-vs-regenerate policy would need definition before implementation. Verified: no restore capability. Assumed: parent-first insert order needed (ips, trends, projects before children).
- Bolt platform findings (documentation-based): Version History restores code but explicitly does not touch the database — deleted records cannot be recovered that way. No Bolt auto-DB restore exists; JSON export is the only safety net; periodic manual exports recommended.
- Migration readiness (partly assumption): schema is standard Supabase SQL with standard `auth.uid()` RLS, no Bolt-specific dependencies; frontend only uses Supabase URL + anon key env vars. Unverified: auth.users migration procedure.
- Trends: manual registration only; no scraping or mock external integrations. Insights built only on user-entered performance records.
- Architecture extensible for future Bionic AI agent and LM Studio (local Qwen API) connections; no coupling now.
- User expects non-destructive investigation before changes: explain files/queries to inspect first; no edits to existing records or unrelated UI.

## Open questions & assumptions

- JSON import/restore is the leading next task; open decisions: conflict policy (skip vs. overwrite on same id), UUID preservation vs. regeneration, insert ordering.
- Supabase credentials must be user-provided via safe setup; possibly not yet configured user-side.
- External integrations (YouTube, TikTok, etc.) and AI agent/LM Studio wiring deferred by design.
- Deeper cross-module linking (prompts↔projects, assets) may need schema migrations.
- Restore/import from exported JSON not implemented — now confirmed as a real gap with a recommended design direction.
- auth.users migration path to an external Supabase project is unverified.