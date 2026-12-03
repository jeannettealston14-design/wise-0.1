-- ============================================================================
-- 006_v2_4_lot_c_sheets_exams_diagrams.sql
-- Migration v2.4 Lot C : Fiches & Résumés de cours (study_sheets),
-- Banque officielle d'épreuves (exam_bank_papers + exam_bank_questions anti-triche),
-- et extension exam_compositions (paper_id + draft_answers_json).
-- Pré-requis : 000 -> 005 déjà appliqués (45 tables public).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. study_sheets (Fiches de révision & résumés sourcés)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS study_sheets (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     uuid NOT NULL,
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id           uuid REFERENCES courses(id) ON DELETE SET NULL,
    resource_id         uuid REFERENCES learning_resources(id) ON DELETE SET NULL,
    resource_version_id uuid REFERENCES resource_versions(id) ON DELETE SET NULL,
    sheet_kind          varchar(24) NOT NULL DEFAULT 'revision_sheet'
                            CHECK (sheet_kind IN ('summary', 'revision_sheet')),
    title               varchar(240) NOT NULL,
    content_md          text NOT NULL,
    key_points_json     jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_block_ids    jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_simulated        boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_sheets_user_course
    ON study_sheets (organization_id, user_id, course_id, updated_at DESC);

ALTER TABLE study_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_sheets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS study_sheets_owner ON study_sheets;
CREATE POLICY study_sheets_owner ON study_sheets FOR ALL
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

GRANT SELECT, INSERT, UPDATE, DELETE ON study_sheets TO app_runtime, app_worker, app_admin;

-- ----------------------------------------------------------------------------
-- 2. exam_bank_papers (Annales BEPC / Probatoire / Bac / Concours / Devoirs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_bank_papers (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     uuid REFERENCES organizations(id) ON DELETE SET NULL,
    course_id           uuid REFERENCES courses(id) ON DELETE SET NULL,
    created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
    title               varchar(240) NOT NULL,
    exam_type           varchar(32) NOT NULL
                            CHECK (exam_type IN ('bepc', 'probatoire', 'bac', 'concours', 'devoir')),
    series              varchar(64),
    subject             varchar(120) NOT NULL,
    education_level     varchar(64),
    exam_year           integer,
    duration_minutes    integer NOT NULL DEFAULT 120 CHECK (duration_minutes BETWEEN 5 AND 360),
    exam_mode           varchar(24) NOT NULL DEFAULT 'concours'
                            CHECK (exam_mode IN ('standard', 'concours', 'apc')),
    scoring_policy_json jsonb NOT NULL DEFAULT '{"correct": 1.0, "wrong": -0.25, "blank": 0.0}'::jsonb,
    instructions_md     text,
    visibility          varchar(24) NOT NULL DEFAULT 'public'
                            CHECK (visibility IN ('public', 'organization', 'private')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_exam_bank_papers_filter
    ON exam_bank_papers (exam_type, subject, visibility, exam_year DESC);

ALTER TABLE exam_bank_papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_bank_papers FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exam_bank_papers_read ON exam_bank_papers;
DROP POLICY IF EXISTS exam_bank_papers_write ON exam_bank_papers;

CREATE POLICY exam_bank_papers_read ON exam_bank_papers FOR SELECT
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR visibility = 'public'
        OR created_by = app.current_user_id()
        OR (visibility = 'organization' AND organization_id = app.current_org_id())
    );

CREATE POLICY exam_bank_papers_write ON exam_bank_papers FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR created_by = app.current_user_id()
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR created_by = app.current_user_id()
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON exam_bank_papers TO app_runtime, app_worker, app_admin;

-- ----------------------------------------------------------------------------
-- 3. exam_bank_questions (Clés de correction masquées à app_runtime — Anti-triche)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_bank_questions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id        uuid NOT NULL REFERENCES exam_bank_papers(id) ON DELETE CASCADE,
    question_order  integer NOT NULL DEFAULT 1,
    question_code   varchar(32) NOT NULL,
    prompt_md       text NOT NULL,
    question_type   varchar(24) NOT NULL DEFAULT 'single_choice'
                        CHECK (question_type IN ('single_choice', 'open_apc', 'numeric_cas')),
    choices_json    jsonb NOT NULL DEFAULT '[]'::jsonb,
    correct_answer  text NOT NULL,
    explanation_md  text,
    max_points      numeric(6,2) NOT NULL DEFAULT 1.0,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (paper_id, question_code)
);

CREATE INDEX IF NOT EXISTS idx_exam_bank_questions_paper
    ON exam_bank_questions (paper_id, question_order ASC);

ALTER TABLE exam_bank_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_bank_questions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exam_bank_questions_read ON exam_bank_questions;
DROP POLICY IF EXISTS exam_bank_questions_worker_write ON exam_bank_questions;

CREATE POLICY exam_bank_questions_read ON exam_bank_questions FOR SELECT
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR EXISTS (
            SELECT 1 FROM exam_bank_papers p
            WHERE p.id = paper_id
        )
    );

CREATE POLICY exam_bank_questions_worker_write ON exam_bank_questions FOR ALL
    USING (current_user IN ('app_worker', 'app_admin'))
    WITH CHECK (current_user IN ('app_worker', 'app_admin'));

REVOKE ALL ON exam_bank_questions FROM PUBLIC, app_runtime;
GRANT SELECT (
    id, paper_id, question_order, question_code, prompt_md,
    question_type, choices_json, max_points, created_at
) ON exam_bank_questions TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON exam_bank_questions TO app_worker, app_admin;

-- ----------------------------------------------------------------------------
-- 4. Extension de exam_compositions (liaison banque d'épreuves & brouillon auto)
-- ----------------------------------------------------------------------------
ALTER TABLE exam_compositions
    ADD COLUMN IF NOT EXISTS paper_id uuid REFERENCES exam_bank_papers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS draft_answers_json jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ----------------------------------------------------------------------------
-- 5. Contrôle bloquant : 48 tables public & 100 % ENABLE + FORCE RLS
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

    IF tbl_count <> 48 THEN
        RAISE EXCEPTION 'Nombre de tables public inattendu apres 006 : % (attendu 48)', tbl_count;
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
