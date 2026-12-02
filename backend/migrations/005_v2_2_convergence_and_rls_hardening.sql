-- ============================================================================
-- 005_v2_2_convergence_and_rls_hardening.sql
-- Migration v2.2 convergence & P0 RLS hardening (Lot A -> Lots B1..B5).
-- Pre-requis : 000 -> 001 -> 002 -> 003 -> 004 deja appliques (39 tables public).
-- Ajoute :
--   - app.schema_migrations (registre idempotent version + checksum SHA-256)
--   - Correctifs P0 RLS & privileges moindre-privilege (user_profiles,
--     learner_guardians, learning_resources, user_refresh_tokens, users)
--   - Index usage_ledger(created_at DESC) & colonnes lease/retry processing_jobs
--   - 6 tables de convergence WISE avec ENABLE + FORCE ROW LEVEL SECURITY (45 tables)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Registre idempotent des migrations dans le schema `app`
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.schema_migrations (
    version     text PRIMARY KEY,
    checksum    text NOT NULL,
    applied_at  timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON app.schema_migrations FROM PUBLIC, app_runtime, app_worker;
GRANT SELECT ON app.schema_migrations TO app_admin;

-- ----------------------------------------------------------------------------
-- 2. Correctifs P0 RLS, moindre-privilege & exploitabilite (usage_ledger, jobs)
-- ----------------------------------------------------------------------------
-- 2.1 user_profiles : app_runtime ne doit jamais modifier platform_role / age_band / requires_guardian_consent / country_code
REVOKE ALL ON user_profiles FROM app_runtime;
GRANT SELECT ON user_profiles TO app_runtime;
GRANT UPDATE (
    display_name, avatar_storage_key, preferred_language,
    education_level, timezone, accessibility_prefs, updated_at
) ON user_profiles TO app_runtime;

DROP POLICY IF EXISTS user_profiles_self ON user_profiles;
DROP POLICY IF EXISTS user_profiles_self_read ON user_profiles;
DROP POLICY IF EXISTS user_profiles_self_update ON user_profiles;
CREATE POLICY user_profiles_self_read ON user_profiles FOR SELECT
    USING (user_id = app.current_user_id());
CREATE POLICY user_profiles_self_update ON user_profiles FOR UPDATE
    USING (user_id = app.current_user_id())
    WITH CHECK (user_id = app.current_user_id());

-- 2.2 learner_guardians : aucune exposition de verification_code_hash / expires hors app_admin
REVOKE ALL ON learner_guardians FROM app_runtime, app_worker;
GRANT SELECT (id, guardian_user_id, learner_user_id, relationship_label, authorization_status, created_at)
    ON learner_guardians TO app_runtime, app_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON learner_guardians TO app_admin;

DROP POLICY IF EXISTS learner_guardians_pending_insert ON learner_guardians;
DROP POLICY IF EXISTS learner_guardians_revoke ON learner_guardians;

-- 2.3 learning_resources : WITH CHECK verifiant propriete du course_id et appartenance organization_id
DROP POLICY IF EXISTS learning_resources_owner_worker_write ON learning_resources;
CREATE POLICY learning_resources_owner_worker_write ON learning_resources FOR ALL
    USING (current_user = 'app_worker' OR owner_user_id = app.current_user_id())
    WITH CHECK (
        current_user = 'app_worker'
        OR (
            owner_user_id = app.current_user_id()
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
            AND (
                course_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM courses c
                    WHERE c.id = course_id
                      AND (
                          c.owner_user_id = app.current_user_id()
                          OR EXISTS (
                              SELECT 1 FROM course_memberships cm
                              WHERE cm.course_id = c.id
                                AND cm.user_id = app.current_user_id()
                                AND cm.course_role IN ('teacher', 'assistant')
                          )
                      )
                )
            )
        )
    );

-- 2.4 user_refresh_tokens : acces strictement reserve a app_admin
REVOKE ALL ON user_refresh_tokens FROM app_runtime, app_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_refresh_tokens TO app_admin;

DROP POLICY IF EXISTS user_refresh_tokens_scope ON user_refresh_tokens;
DROP POLICY IF EXISTS user_refresh_tokens_admin_only ON user_refresh_tokens;
CREATE POLICY user_refresh_tokens_admin_only ON user_refresh_tokens FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

-- 2.5 users : app_worker limite aux seules colonnes non sensibles (jamais password_hash / jetons)
REVOKE ALL ON users FROM app_worker;
GRANT SELECT (id, email, status, created_at) ON users TO app_worker;

-- 2.6 Index budget mensuel & colonnes bail/backoff processing_jobs
CREATE INDEX IF NOT EXISTS idx_usage_ledger_created_desc
    ON usage_ledger (created_at DESC);

ALTER TABLE processing_jobs
    ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_processing_jobs_lease_retry
    ON processing_jobs (status, next_retry_at, lease_expires_at);

-- ----------------------------------------------------------------------------
-- 3. Six tables de convergence WISE (100 % ENABLE + FORCE ROW LEVEL SECURITY)
-- ----------------------------------------------------------------------------

-- 3.1 exam_compositions (Mode Concours / Standard / APC)
CREATE TABLE IF NOT EXISTS exam_compositions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     uuid REFERENCES organizations(id) ON DELETE SET NULL,
    course_id           uuid REFERENCES courses(id) ON DELETE SET NULL,
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    exam_mode           varchar(24) NOT NULL DEFAULT 'standard'
                            CHECK (exam_mode IN ('standard', 'concours', 'apc')),
    scoring_policy_json jsonb NOT NULL DEFAULT '{"correct": 1.0, "wrong": -0.25, "blank": 0.0}'::jsonb,
    started_at          timestamptz NOT NULL DEFAULT now(),
    deadline_at         timestamptz,
    status              varchar(24) NOT NULL DEFAULT 'in_progress'
                            CHECK (status IN ('in_progress', 'submitted', 'graded', 'expired')),
    apc_rubric_json     jsonb NOT NULL DEFAULT '{}'::jsonb,
    indicative_score    numeric(8,2),
    needs_human_review  boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_compositions_user_status
    ON exam_compositions (user_id, status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_compositions_deadline
    ON exam_compositions (status, deadline_at) WHERE status = 'in_progress' AND deadline_at IS NOT NULL;

ALTER TABLE exam_compositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_compositions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exam_compositions_owner_read ON exam_compositions;
DROP POLICY IF EXISTS exam_compositions_owner_insert ON exam_compositions;
DROP POLICY IF EXISTS exam_compositions_owner_update ON exam_compositions;
DROP POLICY IF EXISTS exam_compositions_worker_delete ON exam_compositions;

CREATE POLICY exam_compositions_owner_read ON exam_compositions FOR SELECT
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
        )
    );
CREATE POLICY exam_compositions_owner_insert ON exam_compositions FOR INSERT
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
            AND status = 'in_progress'
        )
    );
CREATE POLICY exam_compositions_owner_update ON exam_compositions FOR UPDATE
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (user_id = app.current_user_id() AND status = 'in_progress')
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (user_id = app.current_user_id() AND status IN ('in_progress', 'submitted'))
    );
CREATE POLICY exam_compositions_worker_delete ON exam_compositions FOR DELETE
    USING (current_user IN ('app_worker', 'app_admin'));

-- 3.2 composition_submission_pages (copies manuscrites 1..8 pages, RLS directe par organization_id)
CREATE TABLE IF NOT EXISTS composition_submission_pages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    composition_id  uuid NOT NULL REFERENCES exam_compositions(id) ON DELETE CASCADE,
    page_index      integer NOT NULL CHECK (page_index BETWEEN 1 AND 8),
    storage_key     text NOT NULL,
    ocr_text        text,
    ocr_confidence  numeric(5,4) CHECK (ocr_confidence IS NULL OR ocr_confidence BETWEEN 0 AND 1),
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (composition_id, page_index)
);
CREATE INDEX IF NOT EXISTS idx_comp_pages_org_comp
    ON composition_submission_pages (organization_id, composition_id);

ALTER TABLE composition_submission_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE composition_submission_pages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comp_pages_scope_read ON composition_submission_pages;
DROP POLICY IF EXISTS comp_pages_scope_write ON composition_submission_pages;

CREATE POLICY comp_pages_scope_read ON composition_submission_pages FOR SELECT
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            (app.current_org_id() IS NULL OR organization_id = app.current_org_id())
            AND EXISTS (
                SELECT 1 FROM exam_compositions ec
                WHERE ec.id = composition_id
                  AND ec.user_id = app.current_user_id()
            )
        )
    );
CREATE POLICY comp_pages_scope_write ON composition_submission_pages FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            (app.current_org_id() IS NULL OR organization_id = app.current_org_id())
            AND EXISTS (
                SELECT 1 FROM exam_compositions ec
                WHERE ec.id = composition_id
                  AND ec.user_id = app.current_user_id()
                  AND ec.status = 'in_progress'
            )
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            (app.current_org_id() IS NULL OR organization_id = app.current_org_id())
            AND EXISTS (
                SELECT 1 FROM exam_compositions ec
                WHERE ec.id = composition_id
                  AND ec.user_id = app.current_user_id()
                  AND ec.status = 'in_progress'
            )
        )
    );

-- 3.3 learner_error_entries (Carnet d'erreurs deduplique par empreinte)
CREATE TABLE IF NOT EXISTS learner_error_entries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id       uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    objective_id    uuid REFERENCES learning_objectives(id) ON DELETE SET NULL,
    source_block_id uuid REFERENCES source_blocks(id) ON DELETE SET NULL,
    fingerprint     varchar(128) NOT NULL,
    status          varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    error_summary   text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, course_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_learner_errors_user_status
    ON learner_error_entries (organization_id, user_id, status);

ALTER TABLE learner_error_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_error_entries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS learner_error_entries_owner ON learner_error_entries;
CREATE POLICY learner_error_entries_owner ON learner_error_entries FOR ALL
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

-- 3.4 fsrs_flashcards (Cartes FSRS-6 reliees aux objectifs et SourceBlocks)
CREATE TABLE IF NOT EXISTS fsrs_flashcards (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id       uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    objective_id    uuid REFERENCES learning_objectives(id) ON DELETE SET NULL,
    source_block_id uuid REFERENCES source_blocks(id) ON DELETE SET NULL,
    front_md        text NOT NULL,
    back_md         text NOT NULL,
    stability       double precision NOT NULL DEFAULT 1.0 CHECK (stability >= 0),
    difficulty      double precision NOT NULL DEFAULT 5.0 CHECK (difficulty >= 0 AND difficulty <= 10),
    reps            integer NOT NULL DEFAULT 0 CHECK (reps >= 0),
    lapses          integer NOT NULL DEFAULT 0 CHECK (lapses >= 0),
    due_at          timestamptz NOT NULL DEFAULT now(),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fsrs_flashcards_due
    ON fsrs_flashcards (organization_id, user_id, due_at ASC);

ALTER TABLE fsrs_flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE fsrs_flashcards FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fsrs_flashcards_owner ON fsrs_flashcards;
CREATE POLICY fsrs_flashcards_owner ON fsrs_flashcards FOR ALL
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

-- 3.5 study_schedule_slots (Planning hebdomadaire 0..6 Lundi..Dimanche)
CREATE TABLE IF NOT EXISTS study_schedule_slots (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_of_week     integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time      time NOT NULL,
    end_time        time NOT NULL CHECK (end_time > start_time),
    subject         varchar(120) NOT NULL,
    activity        varchar(240) NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_study_schedule_user_day
    ON study_schedule_slots (organization_id, user_id, day_of_week, start_time);

ALTER TABLE study_schedule_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_schedule_slots FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS study_schedule_slots_owner ON study_schedule_slots;
CREATE POLICY study_schedule_slots_owner ON study_schedule_slots FOR ALL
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

-- 3.6 semantic_cache (Cloisonne par tenant + cours + version + prompt_version)
CREATE TABLE IF NOT EXISTS semantic_cache (
    organization_id     uuid NOT NULL,
    cache_key           text NOT NULL,
    course_id           uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    resource_version_id uuid NOT NULL REFERENCES resource_versions(id) ON DELETE CASCADE,
    prompt_version      text NOT NULL,
    payload_json        jsonb NOT NULL,
    expires_at          timestamptz NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, cache_key)
);
CREATE INDEX IF NOT EXISTS idx_semantic_cache_expiry
    ON semantic_cache (expires_at);
CREATE INDEX IF NOT EXISTS idx_semantic_cache_course_version
    ON semantic_cache (organization_id, course_id, resource_version_id);

ALTER TABLE semantic_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE semantic_cache FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS semantic_cache_tenant_scope ON semantic_cache;
CREATE POLICY semantic_cache_tenant_scope ON semantic_cache FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            organization_id = COALESCE(app.current_org_id(), app.current_user_id())
            AND EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id)
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            organization_id = COALESCE(app.current_org_id(), app.current_user_id())
            AND EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id)
        )
    );

-- ----------------------------------------------------------------------------
-- 4. Privileges des roles sur les 6 nouvelles tables
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON exam_compositions TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    composition_submission_pages,
    learner_error_entries,
    fsrs_flashcards,
    study_schedule_slots,
    semantic_cache
    TO app_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    exam_compositions,
    composition_submission_pages,
    learner_error_entries,
    fsrs_flashcards,
    study_schedule_slots,
    semantic_cache
    TO app_worker, app_admin;

-- ----------------------------------------------------------------------------
-- 5. Controle bloquant : 45 tables public & 100 % ENABLE + FORCE RLS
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

    IF tbl_count <> 45 THEN
        RAISE EXCEPTION 'Nombre de tables public inattendu apres 005 : % (attendu 45)', tbl_count;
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
