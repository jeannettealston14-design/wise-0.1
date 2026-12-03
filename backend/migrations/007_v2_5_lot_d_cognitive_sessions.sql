-- ============================================================================
-- 007_v2_5_lot_d_cognitive_sessions.sql
-- Migration v2.5 Lot D : Sessions de rappel actif (Blurting & Feynman) avec
-- évaluation déterministe ancrée sur SourceBlocks et persistance RLS.
-- Pré-requis : 000 -> 006 déjà appliqués (48 tables public).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. active_recall_sessions (49e table public)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS active_recall_sessions (
    id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id          uuid NOT NULL,
    user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id                uuid REFERENCES courses(id) ON DELETE SET NULL,
    resource_id              uuid REFERENCES learning_resources(id) ON DELETE SET NULL,
    mode                     varchar(16) NOT NULL CHECK (mode IN ('blurting', 'feynman')),
    topic                    varchar(240) NOT NULL,
    learner_response_md      text NOT NULL,
    score_pct                integer NOT NULL CHECK (score_pct BETWEEN 0 AND 100),
    clarity_score            integer CHECK (clarity_score BETWEEN 0 AND 100),
    covered_points_json      jsonb NOT NULL DEFAULT '[]'::jsonb,
    missed_points_json       jsonb NOT NULL DEFAULT '[]'::jsonb,
    jargon_flags_json        jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_block_ids         jsonb NOT NULL DEFAULT '[]'::jsonb,
    feedback_md              text NOT NULL DEFAULT '',
    created_flashcards_count integer NOT NULL DEFAULT 0,
    created_errors_count     integer NOT NULL DEFAULT 0,
    created_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_active_recall_user_created
    ON active_recall_sessions (organization_id, user_id, created_at DESC);

ALTER TABLE active_recall_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE active_recall_sessions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS active_recall_sessions_owner ON active_recall_sessions;
CREATE POLICY active_recall_sessions_owner ON active_recall_sessions FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND (app.current_org_id() IS NULL OR organization_id = app.current_org_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND (app.current_org_id() IS NULL OR organization_id = app.current_org_id())
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON active_recall_sessions TO app_runtime, app_worker, app_admin;

-- ----------------------------------------------------------------------------
-- 2. Contrôle bloquant : 49 tables public & 100 % ENABLE + FORCE RLS
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    missing_rls text;
    tbl_count integer;
BEGIN
    SELECT count(*)
    INTO tbl_count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE';

    IF tbl_count <> 49 THEN
        RAISE EXCEPTION 'Nombre de tables public inattendu apres 007 : % (attendu 49)', tbl_count;
    END IF;

    SELECT string_agg(c.relname, ', ')
    INTO missing_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);

    IF missing_rls IS NOT NULL THEN
        RAISE EXCEPTION 'Tables sans ENABLE+FORCE ROW LEVEL SECURITY : %', missing_rls;
    END IF;
END;
$$;

COMMIT;
