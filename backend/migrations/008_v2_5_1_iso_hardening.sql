-- ============================================================================
-- 008_v2_5_1_iso_hardening.sql
-- Migration v2.5.1 ISO Security, RLS & RGPD Hardening.
-- Pre-requis : 000 -> 007 deja appliques (49 tables public).
-- Contenu :
--   1. Durcissement RLS multi-tenant strict sur 6 tables (COALESCE org_id/user_id)
--   2. Durcissement exam_compositions (RLS update + moindre-privilege colonnes)
--   3. Durcissement exam_bank_papers_write (verification organization_id)
--   4. Index manquants (exam_compositions.paper_id, exam_bank_papers.created_by)
--   5. Privileges & politiques DELETE RGPD pour app_worker sur 13 tables
--   6. Controle bloquant : 49 tables public & 100 % ENABLE + FORCE RLS
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Durcissement RLS sur les 6 tables a cloisonnement org/utilisateur strict
-- ----------------------------------------------------------------------------

-- 1.1 composition_submission_pages
DROP POLICY IF EXISTS comp_pages_scope_read ON composition_submission_pages;
CREATE POLICY comp_pages_scope_read ON composition_submission_pages FOR SELECT
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            organization_id = COALESCE(app.current_org_id(), app.current_user_id())
            AND EXISTS (
                SELECT 1 FROM exam_compositions ec
                WHERE ec.id = composition_id
                  AND ec.user_id = app.current_user_id()
            )
        )
    );

DROP POLICY IF EXISTS comp_pages_scope_write ON composition_submission_pages;
CREATE POLICY comp_pages_scope_write ON composition_submission_pages FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            organization_id = COALESCE(app.current_org_id(), app.current_user_id())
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
            organization_id = COALESCE(app.current_org_id(), app.current_user_id())
            AND EXISTS (
                SELECT 1 FROM exam_compositions ec
                WHERE ec.id = composition_id
                  AND ec.user_id = app.current_user_id()
                  AND ec.status = 'in_progress'
            )
        )
    );

-- 1.2 learner_error_entries
DROP POLICY IF EXISTS learner_error_entries_owner ON learner_error_entries;
CREATE POLICY learner_error_entries_owner ON learner_error_entries FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    );

-- 1.3 fsrs_flashcards
DROP POLICY IF EXISTS fsrs_flashcards_owner ON fsrs_flashcards;
CREATE POLICY fsrs_flashcards_owner ON fsrs_flashcards FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    );

-- 1.4 study_schedule_slots
DROP POLICY IF EXISTS study_schedule_slots_owner ON study_schedule_slots;
CREATE POLICY study_schedule_slots_owner ON study_schedule_slots FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    );

-- 1.5 study_sheets
DROP POLICY IF EXISTS study_sheets_owner ON study_sheets;
CREATE POLICY study_sheets_owner ON study_sheets FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    );

-- 1.6 active_recall_sessions
DROP POLICY IF EXISTS active_recall_sessions_owner ON active_recall_sessions;
CREATE POLICY active_recall_sessions_owner ON active_recall_sessions FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND organization_id = COALESCE(app.current_org_id(), app.current_user_id())
        )
    );

-- ----------------------------------------------------------------------------
-- 2. exam_compositions : RLS UPDATE + restriction colonnes app_runtime
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS exam_compositions_owner_update ON exam_compositions;
CREATE POLICY exam_compositions_owner_update ON exam_compositions FOR UPDATE
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND status = 'in_progress'
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            user_id = app.current_user_id()
            AND status IN ('in_progress', 'submitted')
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
        )
    );

REVOKE UPDATE ON exam_compositions FROM app_runtime;
GRANT UPDATE (status, draft_answers_json, updated_at) ON exam_compositions TO app_runtime;

-- ----------------------------------------------------------------------------
-- 3. exam_bank_papers : controle organisation sur exam_bank_papers_write
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS exam_bank_papers_write ON exam_bank_papers;
CREATE POLICY exam_bank_papers_write ON exam_bank_papers FOR ALL
    USING (
        current_user IN ('app_worker', 'app_admin')
        OR (
            created_by = app.current_user_id()
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
        )
    )
    WITH CHECK (
        current_user IN ('app_worker', 'app_admin')
        OR (
            created_by = app.current_user_id()
            AND (organization_id IS NULL OR organization_id = app.current_org_id())
        )
    );

-- ----------------------------------------------------------------------------
-- 4. Index de performance et jointures
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_exam_compositions_paper_id
    ON exam_compositions (paper_id);
CREATE INDEX IF NOT EXISTS idx_exam_bank_papers_created_by
    ON exam_bank_papers (created_by);

-- ----------------------------------------------------------------------------
-- 5. Privileges & politiques DELETE RGPD pour app_worker
-- ----------------------------------------------------------------------------
GRANT SELECT (id, user_id) ON subscriptions TO app_worker;

GRANT DELETE ON
    conversations,
    notifications,
    assessment_attempts,
    mastery_evidence,
    learner_mastery,
    subscriptions,
    composition_submission_pages,
    exam_compositions,
    learner_error_entries,
    fsrs_flashcards,
    study_schedule_slots,
    study_sheets,
    active_recall_sessions
    TO app_worker;

DROP POLICY IF EXISTS conversations_worker_delete ON conversations;
CREATE POLICY conversations_worker_delete ON conversations FOR DELETE
    USING (current_user = 'app_worker');

DROP POLICY IF EXISTS subscriptions_worker_delete ON subscriptions;
CREATE POLICY subscriptions_worker_delete ON subscriptions FOR DELETE
    USING (current_user = 'app_worker');

-- ----------------------------------------------------------------------------
-- 6. Controle bloquant : 49 tables public & 100 % ENABLE + FORCE RLS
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
        RAISE EXCEPTION 'Nombre de tables public inattendu apres 008 : % (attendu 49)', tbl_count;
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
