-- ============================================================================
-- 003_v2_0_1_p0_hardening.sql
-- Migration additive post-v2.0 documentee (Decisions D-21 a D-29).
-- Pre-requis : 000_create_roles.sql, 001_schema_postgresql_v1.0.sql (30 tables)
--              et 002_MPD_PostgreSQL_v2.0_migration.sql (37 tables) deja appliques.
-- Ne supprime aucune table ni politique RLS existante sans remplacement plus sur.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Nettoyage integrite & index (D-26, D-29)
-- ----------------------------------------------------------------------------
-- Supprime la FK simple contradictoire (ON DELETE SET NULL) sur source_blocks.parent_block_id
-- tout en conservant fk_source_blocks_parent_same_version.
ALTER TABLE source_blocks DROP CONSTRAINT IF EXISTS source_blocks_parent_block_id_fkey;

-- Supprime l'index HNSW non filtre v1.0 qui melangerait les espaces d'embedding.
DROP INDEX IF EXISTS idx_chunks_embedding_hnsw;

-- Interdit la suppression directe d'une version publiee (immuabilite complete D-29).
CREATE OR REPLACE FUNCTION app.prevent_published_version_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.published_at IS NOT NULL THEN
        RAISE EXCEPTION 'Une version publiee ne peut pas etre supprimee ; archiver la ressource logique.';
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_resource_version_no_delete ON resource_versions;
CREATE TRIGGER trg_resource_version_no_delete
BEFORE DELETE ON resource_versions
FOR EACH ROW EXECUTE FUNCTION app.prevent_published_version_delete();

-- ----------------------------------------------------------------------------
-- 2. Colonnes P0 manquantes pour F-003, F-009, F-013, F-017, §8.5, §11.5, §12.5
-- ----------------------------------------------------------------------------
-- Identite, verification email, suppression douce 30/90 jours, tranche d'age mineur
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS email_verification_token_hash char(64),
    ADD COLUMN IF NOT EXISTS password_reset_token_hash char(64),
    ADD COLUMN IF NOT EXISTS password_reset_expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
    ADD COLUMN IF NOT EXISTS purge_after timestamptz;

ALTER TABLE user_profiles
    ADD COLUMN IF NOT EXISTS age_band varchar(24)
        CHECK (age_band IS NULL OR age_band IN ('under_13','13_15','16_17','adult','unspecified')),
    ADD COLUMN IF NOT EXISTS requires_guardian_consent boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS platform_role varchar(24) NOT NULL DEFAULT 'learner'
        CHECK (platform_role IN ('learner','teacher','guardian','admin'));

-- Tracabilite jobs (§11.5 & F-019)
ALTER TABLE processing_jobs
    ADD COLUMN IF NOT EXISTS correlation_id uuid,
    ADD COLUMN IF NOT EXISTS progress_pct smallint NOT NULL DEFAULT 0
        CHECK (progress_pct BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS dead_lettered_at timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_processing_jobs_dlq
    ON processing_jobs(dead_lettered_at DESC) WHERE dead_lettered_at IS NOT NULL;

-- Signalement de citation erronee (F-009 & §9.1)
ALTER TABLE message_citations
    ADD COLUMN IF NOT EXISTS flagged_incorrect boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS flagged_reason text,
    ADD COLUMN IF NOT EXISTS flagged_at timestamptz;

-- Rappels espaces J+1 / J+3 / J+7 (§8.5)
ALTER TABLE learner_mastery
    ADD COLUMN IF NOT EXISTS next_review_at timestamptz,
    ADD COLUMN IF NOT EXISTS review_interval_days smallint NOT NULL DEFAULT 1
        CHECK (review_interval_days >= 1),
    ADD COLUMN IF NOT EXISTS review_stage smallint NOT NULL DEFAULT 0
        CHECK (review_stage >= 0);

CREATE INDEX IF NOT EXISTS idx_learner_mastery_next_review
    ON learner_mastery(user_id, next_review_at) WHERE next_review_at IS NOT NULL;

-- Provenance obligatoire des items d'evaluation (F-013 & Mastery)
ALTER TABLE assessments
    ADD COLUMN IF NOT EXISTS source_resource_version_id uuid
        REFERENCES resource_versions(id) ON DELETE SET NULL;

ALTER TABLE assessment_items
    ADD COLUMN IF NOT EXISTS objective_id uuid
        REFERENCES learning_objectives(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS resource_version_id uuid
        REFERENCES resource_versions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_block_id uuid,
    ADD COLUMN IF NOT EXISTS difficulty varchar(20) NOT NULL DEFAULT 'standard'
        CHECK (difficulty IN ('easy','standard','advanced')),
    ADD COLUMN IF NOT EXISTS question_fingerprint char(64);

ALTER TABLE assessment_items
    ADD CONSTRAINT fk_assessment_items_source_block
    FOREIGN KEY (source_block_id, resource_version_id)
    REFERENCES source_blocks(id, resource_version_id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_assessment_items_objective
    ON assessment_items(objective_id);

-- ----------------------------------------------------------------------------
-- 3. Tables operationnelles P0 : codes d'invitation (F-003) & refresh tokens (§12.1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS course_invitations (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id       uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    created_by      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invite_code     varchar(32) NOT NULL UNIQUE,
    target_role     varchar(20) NOT NULL DEFAULT 'learner'
        CHECK (target_role IN ('learner','assistant')),
    max_uses        integer CHECK (max_uses IS NULL OR max_uses > 0),
    use_count       integer NOT NULL DEFAULT 0 CHECK (use_count >= 0),
    expires_at      timestamptz NOT NULL,
    revoked_at      timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_invitations_course
    ON course_invitations(course_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS user_refresh_tokens (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      char(64) NOT NULL UNIQUE,
    expires_at      timestamptz NOT NULL,
    revoked_at      timestamptz,
    replaced_by_id  uuid REFERENCES user_refresh_tokens(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user
    ON user_refresh_tokens(user_id, expires_at DESC);

ALTER TABLE course_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE user_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_refresh_tokens FORCE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 4. Durcissement RLS (D-21, D-22, D-23, D-27)
-- ----------------------------------------------------------------------------
-- Helper SECURITY DEFINER borne pour verifier l'appartenance a un cours sans recursion RLS.
CREATE OR REPLACE FUNCTION app.is_course_member(p_course_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.course_memberships cm
        WHERE cm.course_id = p_course_id
          AND cm.user_id = app.current_user_id()
    )
$$;

-- Cours : autorise les membres inscrits (cours prive via code d'invitation F-003)
-- ainsi que les services controles app_admin et app_worker.
DROP POLICY IF EXISTS courses_shared_read ON courses;
CREATE POLICY courses_shared_read ON courses FOR SELECT
    USING (
        owner_user_id = app.current_user_id()
        OR visibility = 'public'
        OR (visibility = 'organization' AND organization_id = app.current_org_id())
        OR app.is_course_member(id)
        OR current_user IN ('app_admin', 'app_worker')
    );

-- Politiques course_invitations : proprietaire du cours ou app_admin uniquement.
CREATE POLICY course_invitations_owner_manage ON course_invitations FOR ALL
    USING (
        current_user = 'app_admin'
        OR EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id AND c.owner_user_id = app.current_user_id())
    )
    WITH CHECK (
        current_user = 'app_admin'
        OR EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id AND c.owner_user_id = app.current_user_id())
    );

-- Refresh tokens : proprietaire ou app_admin (service d'identite).
CREATE POLICY user_refresh_tokens_scope ON user_refresh_tokens FOR ALL
    USING (current_user = 'app_admin' OR user_id = app.current_user_id())
    WITH CHECK (current_user = 'app_admin' OR user_id = app.current_user_id());

-- Identite & organisations : service d'identite/admin controle (app_admin) + lecture worker si requis.
CREATE POLICY users_admin_service ON users FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

CREATE POLICY user_profiles_admin_worker_read ON user_profiles FOR SELECT
    USING (current_user IN ('app_admin', 'app_worker'));

CREATE POLICY user_profiles_admin_write ON user_profiles FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

CREATE POLICY organizations_admin_manage ON organizations FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

CREATE POLICY org_memberships_admin_all ON organization_memberships FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

-- Tutelle & consentement parental (D-23) :
-- Seul app_admin (apres verification) peut activer un lien ou accorder un consentement 'granted'.
CREATE POLICY learner_guardians_admin_manage ON learner_guardians FOR ALL
    USING (current_user = 'app_admin')
    WITH CHECK (current_user = 'app_admin');

DROP POLICY IF EXISTS guardian_consents_guardian_write ON guardian_consents;
DROP POLICY IF EXISTS guardian_consents_guardian_update ON guardian_consents;

CREATE POLICY guardian_consents_guardian_insert ON guardian_consents FOR INSERT
    WITH CHECK (
        current_user = 'app_admin'
        OR (
            consent_status IN ('pending', 'denied')
            AND EXISTS (
                SELECT 1 FROM learner_guardians lg
                WHERE lg.id = learner_guardian_id
                  AND lg.guardian_user_id = app.current_user_id()
            )
        )
    );

CREATE POLICY guardian_consents_guardian_revoke ON guardian_consents FOR UPDATE
    USING (
        current_user = 'app_admin'
        OR EXISTS (
            SELECT 1 FROM learner_guardians lg
            WHERE lg.id = learner_guardian_id
              AND lg.guardian_user_id = app.current_user_id()
        )
    )
    WITH CHECK (
        current_user = 'app_admin'
        OR (
            consent_status IN ('revoked', 'denied')
            AND EXISTS (
                SELECT 1 FROM learner_guardians lg
                WHERE lg.id = learner_guardian_id
                  AND lg.guardian_user_id = app.current_user_id()
            )
        )
    );

CREATE POLICY guardian_consents_admin_worker_read ON guardian_consents FOR SELECT
    USING (current_user IN ('app_admin', 'app_worker'));

CREATE POLICY learner_guardians_worker_read ON learner_guardians FOR SELECT
    USING (current_user = 'app_worker');

-- Conversations & citations : lecture/ecriture worker pour scoring/audit asynchrone
CREATE POLICY conversations_worker_read ON conversations FOR SELECT
    USING (current_user = 'app_worker');
CREATE POLICY messages_worker_read ON messages FOR SELECT
    USING (current_user = 'app_worker');
CREATE POLICY citations_worker_read ON message_citations FOR SELECT
    USING (current_user = 'app_worker');
CREATE POLICY tutor_sessions_worker_read ON tutor_sessions FOR SELECT
    USING (current_user = 'app_worker');

-- Consommation (usage_ledger) : insertion autorisee pour app_runtime sur sa propre ligne
-- et lecture globale reservee a app_admin (D-27).
CREATE POLICY usage_ledger_runtime_insert ON usage_ledger FOR INSERT
    WITH CHECK (user_id = app.current_user_id());
CREATE POLICY usage_ledger_admin_read ON usage_ledger FOR SELECT
    USING (current_user = 'app_admin');

-- Journaux d'audit (audit_events) : lecture reservee a app_admin (CDC §12.2 p.19, D-27).
DROP POLICY IF EXISTS audit_events_actor_read ON audit_events;
CREATE POLICY audit_events_admin_read ON audit_events FOR SELECT
    USING (current_user = 'app_admin');

-- Jobs & ressources : lecture globale pour monitoring admin
CREATE POLICY processing_jobs_admin_read ON processing_jobs FOR SELECT
    USING (current_user = 'app_admin');
CREATE POLICY processing_jobs_admin_write ON processing_jobs FOR UPDATE
    USING (current_user = 'app_admin') WITH CHECK (current_user = 'app_admin');
CREATE POLICY learning_resources_admin_read ON learning_resources FOR SELECT
    USING (current_user = 'app_admin');
CREATE POLICY resource_versions_admin_read ON resource_versions FOR SELECT
    USING (current_user = 'app_admin');
CREATE POLICY subscriptions_admin_manage ON subscriptions FOR ALL
    USING (current_user = 'app_admin') WITH CHECK (current_user = 'app_admin');

-- ----------------------------------------------------------------------------
-- 5. Privileges schemas, fonctions, sequences et tables (moindre privilege)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA app TO app_runtime, app_worker, app_admin;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO app_runtime, app_worker, app_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime, app_worker, app_admin;

-- app_runtime : lecture/ecriture metier standard, SANS colonnes sensibles users ni baremes evaluations.
GRANT SELECT (id, email, status, email_verified_at, last_login_at, created_at, updated_at, deleted_at, purge_after)
    ON users TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON user_profiles TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON organizations TO app_runtime;
GRANT SELECT ON organization_memberships TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON learner_guardians TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON guardian_consents TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON courses TO app_runtime;
GRANT SELECT ON course_memberships TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON course_invitations TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON course_modules TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning_objectives TO app_runtime;
GRANT SELECT ON concepts TO app_runtime;
GRANT SELECT, INSERT, DELETE ON objective_concepts TO app_runtime;
GRANT SELECT, INSERT, DELETE ON learning_objective_prerequisites TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning_resources TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON resource_versions TO app_runtime;
GRANT SELECT ON resource_pages, resource_chunks, resource_chunk_blocks, source_blocks, transcript_segments, resource_concepts TO app_runtime;
GRANT SELECT, INSERT ON processing_jobs TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON conversations, messages, message_citations, tutor_sessions TO app_runtime;
GRANT SELECT ON learner_mastery, mastery_evidence TO app_runtime;
GRANT SELECT ON subscriptions TO app_runtime;
GRANT SELECT, INSERT ON usage_ledger TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON notifications TO app_runtime;
GRANT INSERT ON audit_events TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON user_refresh_tokens TO app_runtime;

-- Complete les colonnes autorisees en lecture sur assessments/assessment_items pour app_runtime
-- SANS JAMAIS exposer is_correct, explanation, rubric, awarded_points ou feedback.
GRANT SELECT (source_resource_id, source_resource_version_id, settings)
    ON assessments TO app_runtime;
GRANT SELECT (objective_id, resource_version_id, source_block_id, difficulty, question_fingerprint)
    ON assessment_items TO app_runtime;

-- app_worker : ingestion, indexation, scoring, creation/correction d'evaluations, mastery, usage/audit.
GRANT SELECT ON users, user_profiles, organizations, organization_memberships,
    courses, course_memberships, learner_guardians, guardian_consents,
    conversations, messages, message_citations, tutor_sessions TO app_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON course_modules, learning_objectives, concepts,
    objective_concepts, learning_objective_prerequisites,
    learning_resources, resource_versions, resource_pages, resource_chunks,
    resource_chunk_blocks, source_blocks, transcript_segments, resource_concepts,
    processing_jobs, learner_mastery, mastery_evidence,
    assessments, assessment_items, assessment_choices, assessment_attempts, assessment_answers,
    notifications TO app_worker;
GRANT INSERT ON usage_ledger, audit_events TO app_worker;

-- app_admin : identite, appartenances, consentements verifies, invitations, monitoring & audit.
GRANT SELECT, INSERT, UPDATE, DELETE ON users, user_profiles, user_refresh_tokens,
    organizations, organization_memberships, learner_guardians, guardian_consents,
    course_memberships, course_invitations, subscriptions TO app_admin;
GRANT SELECT ON courses, learning_resources, resource_versions, usage_ledger, audit_events TO app_admin;
GRANT SELECT, UPDATE ON processing_jobs TO app_admin;
GRANT INSERT ON audit_events TO app_admin;

COMMIT;
