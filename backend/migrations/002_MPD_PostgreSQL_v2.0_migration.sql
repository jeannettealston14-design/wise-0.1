-- ============================================================================
-- AGENT PEDAGOGIQUE MULTIMODAL - MIGRATION MPD v1.0 -> v2.0
-- Cible : PostgreSQL 16+ ; extensions pgcrypto, citext et pgvector deja presentes.
-- Pre-requis : schema v1.0 fourni dans schema_postgresql.sql deja applique.
-- Cette migration est additive et doit etre executee sur une sauvegarde de test.
-- Elle ne remplace PAS le script d'initialisation d'une base neuve.
-- Tables v1.0 : 30. Nouvelles tables v2.0 : 7. Total cible : 37.
-- Embeddings P0 : text-embedding-3-small, 1536 dimensions par defaut.
-- ============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS app;

-- ---------------------------------------------------------------------------
-- 1. Versionnement immuable des ressources
-- ---------------------------------------------------------------------------
CREATE TABLE resource_versions (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id                 uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    version_no                  integer NOT NULL CHECK (version_no > 0),
    storage_key                 text NOT NULL UNIQUE,
    original_filename           varchar(512) NOT NULL,
    mime_type                   varchar(160) NOT NULL,
    file_size_bytes             bigint NOT NULL CHECK (file_size_bytes >= 0),
    sha256                      char(64),
    language_code               varchar(12) NOT NULL DEFAULT 'fr',
    processing_status           resource_status NOT NULL DEFAULT 'uploaded',
    extractor_name              varchar(120),
    extractor_version           varchar(120),
    extraction_confidence_avg   numeric(5,4)
        CHECK (extraction_confidence_avg IS NULL OR extraction_confidence_avg BETWEEN 0 AND 1),
    extraction_warnings         jsonb NOT NULL DEFAULT '[]'::jsonb,
    published_at                timestamptz,
    created_by                  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (resource_id, version_no),
    UNIQUE (id, resource_id),
    CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-fA-F]{64}$')
);

CREATE OR REPLACE FUNCTION app.prevent_published_version_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.published_at IS NOT NULL AND (
        NEW.resource_id IS DISTINCT FROM OLD.resource_id OR
        NEW.version_no IS DISTINCT FROM OLD.version_no OR
        NEW.storage_key IS DISTINCT FROM OLD.storage_key OR
        NEW.original_filename IS DISTINCT FROM OLD.original_filename OR
        NEW.mime_type IS DISTINCT FROM OLD.mime_type OR
        NEW.file_size_bytes IS DISTINCT FROM OLD.file_size_bytes OR
        NEW.sha256 IS DISTINCT FROM OLD.sha256 OR
        NEW.language_code IS DISTINCT FROM OLD.language_code OR
        NEW.extractor_name IS DISTINCT FROM OLD.extractor_name OR
        NEW.extractor_version IS DISTINCT FROM OLD.extractor_version OR
        NEW.created_by IS DISTINCT FROM OLD.created_by OR
        NEW.created_at IS DISTINCT FROM OLD.created_at OR
        NEW.published_at IS DISTINCT FROM OLD.published_at
    ) THEN
        RAISE EXCEPTION 'Une version publiee est immuable ; creer une nouvelle resource_version.';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_resource_version_immutable
BEFORE UPDATE ON resource_versions
FOR EACH ROW EXECUTE FUNCTION app.prevent_published_version_update();

-- Backfill : chaque ressource existante devient sa version 1.
INSERT INTO resource_versions (
    resource_id, version_no, storage_key, original_filename, mime_type,
    file_size_bytes, sha256, language_code, processing_status, created_at
)
SELECT
    lr.id, 1, lr.storage_key, lr.original_filename, lr.mime_type,
    lr.file_size_bytes, lr.sha256,
    COALESCE(lr.language_code, 'fr'), lr.processing_status, lr.created_at
FROM learning_resources lr
WHERE NOT EXISTS (
    SELECT 1 FROM resource_versions rv WHERE rv.resource_id = lr.id
);

ALTER TABLE learning_resources
    ADD COLUMN current_version_id uuid;

UPDATE learning_resources lr
SET current_version_id = rv.id
FROM resource_versions rv
WHERE rv.resource_id = lr.id AND rv.version_no = 1;

ALTER TABLE learning_resources
    ADD CONSTRAINT fk_learning_resources_current_version
    FOREIGN KEY (current_version_id, id)
    REFERENCES resource_versions(id, resource_id)
    DEFERRABLE INITIALLY DEFERRED;

-- Les anciennes colonnes binaires restent presentes pour compatibilite de lecture.
-- Elles sont depreciees : toute nouvelle version doit etre ecrite dans resource_versions.
COMMENT ON COLUMN learning_resources.storage_key IS 'DEPRECATED v2.0: utiliser resource_versions.storage_key.';
COMMENT ON COLUMN learning_resources.sha256 IS 'DEPRECATED v2.0: utiliser resource_versions.sha256.';
COMMENT ON COLUMN learning_resources.current_version_id IS 'Version active pour les nouvelles sessions ; versions precedentes conservees.';
COMMENT ON COLUMN learning_resources.extracted_text IS 'DEPRECATED v2.0: utiliser source_blocks/resource_chunks attaches a resource_versions.';

-- ---------------------------------------------------------------------------
-- 2. Versionner les objets derivés, jobs et citations existants
-- ---------------------------------------------------------------------------
ALTER TABLE resource_pages ADD COLUMN resource_version_id uuid;
UPDATE resource_pages p
SET resource_version_id = lr.current_version_id
FROM learning_resources lr
WHERE p.resource_id = lr.id;
ALTER TABLE resource_pages ALTER COLUMN resource_version_id SET NOT NULL;
ALTER TABLE resource_pages
    ADD CONSTRAINT fk_resource_pages_version
    FOREIGN KEY (resource_version_id, resource_id)
    REFERENCES resource_versions(id, resource_id) ON DELETE CASCADE;
ALTER TABLE resource_pages ADD CONSTRAINT uq_resource_pages_id_version UNIQUE (id, resource_version_id);

DROP INDEX IF EXISTS uq_resource_page_number;
DROP INDEX IF EXISTS uq_resource_frame_number;
CREATE UNIQUE INDEX uq_resource_page_number_v2
    ON resource_pages(resource_version_id, page_number) WHERE page_number IS NOT NULL;
CREATE UNIQUE INDEX uq_resource_frame_number_v2
    ON resource_pages(resource_version_id, frame_number) WHERE frame_number IS NOT NULL;

ALTER TABLE resource_chunks ADD COLUMN resource_version_id uuid;
UPDATE resource_chunks c
SET resource_version_id = lr.current_version_id
FROM learning_resources lr
WHERE c.resource_id = lr.id;
ALTER TABLE resource_chunks ALTER COLUMN resource_version_id SET NOT NULL;
ALTER TABLE resource_chunks
    ADD CONSTRAINT fk_resource_chunks_version
    FOREIGN KEY (resource_version_id, resource_id)
    REFERENCES resource_versions(id, resource_id) ON DELETE CASCADE;
-- Remplace la FK page_id simple par une FK composite : un chunk ne peut pas
-- pointer vers une page appartenant à une autre version de la ressource.
ALTER TABLE resource_chunks DROP CONSTRAINT IF EXISTS resource_chunks_page_id_fkey;
ALTER TABLE resource_chunks
    ADD CONSTRAINT fk_resource_chunks_page_same_version
    FOREIGN KEY (page_id, resource_version_id)
    REFERENCES resource_pages(id, resource_version_id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE resource_chunks ADD CONSTRAINT uq_resource_chunks_id_version UNIQUE (id, resource_version_id);
ALTER TABLE resource_chunks DROP CONSTRAINT IF EXISTS resource_chunks_resource_id_chunk_index_key;
ALTER TABLE resource_chunks ADD CONSTRAINT uq_resource_chunks_version_index UNIQUE (resource_version_id, chunk_index);

ALTER TABLE processing_jobs ADD COLUMN resource_version_id uuid;
UPDATE processing_jobs j
SET resource_version_id = lr.current_version_id
FROM learning_resources lr
WHERE j.resource_id = lr.id;
ALTER TABLE processing_jobs ALTER COLUMN resource_version_id SET NOT NULL;
ALTER TABLE processing_jobs
    ADD CONSTRAINT fk_processing_jobs_version
    FOREIGN KEY (resource_version_id, resource_id)
    REFERENCES resource_versions(id, resource_id) ON DELETE CASCADE;

ALTER TABLE message_citations ADD COLUMN resource_version_id uuid;
ALTER TABLE message_citations ADD COLUMN source_block_id uuid;
ALTER TABLE message_citations ADD COLUMN citation_mapping_status varchar(32) NOT NULL DEFAULT 'legacy_unmapped'
    CHECK (citation_mapping_status IN ('verified','legacy_unmapped','legacy_assumed_current'));
UPDATE message_citations mc
SET resource_version_id = lr.current_version_id,
    citation_mapping_status = 'legacy_unmapped'
FROM learning_resources lr
WHERE mc.resource_id = lr.id;
ALTER TABLE message_citations ALTER COLUMN resource_version_id SET NOT NULL;
ALTER TABLE message_citations
    ADD CONSTRAINT fk_message_citations_version
    FOREIGN KEY (resource_version_id, resource_id)
    REFERENCES resource_versions(id, resource_id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. SourceBlock canonique et mapping chunk <-> bloc
-- ---------------------------------------------------------------------------
CREATE TABLE source_blocks (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_version_id     uuid NOT NULL REFERENCES resource_versions(id) ON DELETE CASCADE,
    resource_page_id        uuid,
    parent_block_id         uuid REFERENCES source_blocks(id) ON DELETE SET NULL,
    block_type              varchar(32) NOT NULL CHECK (block_type IN (
                                'title','paragraph','list_item','table','table_cell',
                                'image_region','equation','ocr_region','transcript_segment','other'
                            )),
    ordinal                 integer NOT NULL CHECK (ordinal >= 0),
    locator                 jsonb NOT NULL DEFAULT '{}'::jsonb,
    text_content            text,
    normalized_text         text,
    extraction_confidence   numeric(5,4)
        CHECK (extraction_confidence IS NULL OR extraction_confidence BETWEEN 0 AND 1),
    confidence_method       varchar(80),
    review_required         boolean NOT NULL DEFAULT false,
    extractor_name          varchar(120),
    extractor_version       varchar(120),
    created_at              timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, resource_version_id),
    FOREIGN KEY (resource_page_id, resource_version_id)
        REFERENCES resource_pages(id, resource_version_id) ON DELETE CASCADE
);
CREATE INDEX idx_source_blocks_version_ordinal ON source_blocks(resource_version_id, ordinal);
CREATE INDEX idx_source_blocks_review ON source_blocks(resource_version_id, review_required)
    WHERE review_required = true;
ALTER TABLE source_blocks
    ADD CONSTRAINT fk_source_blocks_parent_same_version
    FOREIGN KEY (parent_block_id, resource_version_id)
    REFERENCES source_blocks(id, resource_version_id) ON DELETE CASCADE;

CREATE TABLE resource_chunk_blocks (
    chunk_id                uuid NOT NULL,
    source_block_id         uuid NOT NULL,
    resource_version_id     uuid NOT NULL,
    sequence_no             integer NOT NULL DEFAULT 0 CHECK (sequence_no >= 0),
    char_start               integer CHECK (char_start IS NULL OR char_start >= 0),
    char_end                 integer CHECK (char_end IS NULL OR char_end >= 0),
    created_at              timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (chunk_id, source_block_id),
    FOREIGN KEY (chunk_id, resource_version_id)
        REFERENCES resource_chunks(id, resource_version_id) ON DELETE CASCADE,
    FOREIGN KEY (source_block_id, resource_version_id)
        REFERENCES source_blocks(id, resource_version_id) ON DELETE CASCADE,
    CHECK (char_start IS NULL OR char_end IS NULL OR char_end >= char_start)
);
CREATE INDEX idx_chunk_blocks_source ON resource_chunk_blocks(source_block_id);

ALTER TABLE message_citations
    ADD CONSTRAINT fk_message_citations_source_block
    FOREIGN KEY (source_block_id, resource_version_id)
    REFERENCES source_blocks(id, resource_version_id) ON DELETE RESTRICT;
CREATE INDEX idx_citations_source_version ON message_citations(resource_version_id, source_block_id);

ALTER TABLE resource_chunks
    ADD COLUMN source_mapping_status varchar(24) NOT NULL DEFAULT 'legacy_unmapped'
    CHECK (source_mapping_status IN ('mapped','legacy_unmapped','mapping_failed'));
COMMENT ON COLUMN resource_chunks.source_mapping_status IS 'Un chunk ne devient mapped qu apres creation des liens resource_chunk_blocks.';
COMMENT ON COLUMN source_blocks.extraction_confidence IS 'Confiance d extraction du bloc, entre 0 et 1 ; NULL signifie non mesuree.';

-- ---------------------------------------------------------------------------
-- 4. Recherche lexicale multilingue à priorité française
-- ---------------------------------------------------------------------------
ALTER TABLE resource_chunks ADD COLUMN language_code varchar(12) NOT NULL DEFAULT 'fr';
ALTER TABLE resource_chunks DROP COLUMN search_vector;
ALTER TABLE resource_chunks
    ADD COLUMN search_vector tsvector
    GENERATED ALWAYS AS (
        to_tsvector(
            CASE WHEN language_code LIKE 'fr%' THEN 'french'::regconfig
                 ELSE 'simple'::regconfig END,
            COALESCE(chunk_text, '')
        )
    ) STORED;
CREATE INDEX idx_chunks_search_vector_v2 ON resource_chunks USING gin(search_vector);

-- Espace d'embedding distinct. Les lignes héritées dont le modèle n'est pas connu
-- ne sont pas supprimées, mais sont à ré-embedder avant retrieval sémantique.
ALTER TABLE resource_chunks
    ADD COLUMN embedding_space_id varchar(160) NOT NULL DEFAULT 'legacy-unverified-1536';
ALTER TABLE resource_chunks
    ADD COLUMN embedding_dimensions smallint NOT NULL DEFAULT 1536
    CHECK (embedding_dimensions > 0);
CREATE INDEX idx_chunks_embedding_space ON resource_chunks(embedding_space_id);
CREATE INDEX idx_chunks_embedding_hnsw_v2 ON resource_chunks
    USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)
    WHERE embedding_space_id = 'openai:text-embedding-3-small:1536:v1';
COMMENT ON COLUMN resource_chunks.embedding_space_id IS 'Ex. openai:text-embedding-3-small:1536:v1 ; ne jamais mélanger des espaces.';

-- ---------------------------------------------------------------------------
-- 5. Audio P1 : segments transcrits et diarisation
-- ---------------------------------------------------------------------------
CREATE TABLE transcript_segments (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_version_id     uuid NOT NULL REFERENCES resource_versions(id) ON DELETE CASCADE,
    resource_page_id        uuid,
    segment_index           integer NOT NULL CHECK (segment_index >= 0),
    start_ms                bigint NOT NULL CHECK (start_ms >= 0),
    end_ms                  bigint NOT NULL CHECK (end_ms >= start_ms),
    speaker_label           varchar(80) NOT NULL DEFAULT 'speaker_1',
    speaker_index           smallint CHECK (speaker_index IS NULL OR speaker_index >= 0),
    transcript_text         text NOT NULL,
    transcription_confidence numeric(5,4)
        CHECK (transcription_confidence IS NULL OR transcription_confidence BETWEEN 0 AND 1),
    diarization_confidence  numeric(5,4)
        CHECK (diarization_confidence IS NULL OR diarization_confidence BETWEEN 0 AND 1),
    language_code           varchar(12) NOT NULL DEFAULT 'fr',
    created_at              timestamptz NOT NULL DEFAULT now(),
    UNIQUE (resource_version_id, segment_index),
    FOREIGN KEY (resource_page_id, resource_version_id)
        REFERENCES resource_pages(id, resource_version_id) ON DELETE RESTRICT
);
CREATE INDEX idx_transcript_segments_timeline
    ON transcript_segments(resource_version_id, start_ms, end_ms);

-- ---------------------------------------------------------------------------
-- 6. Preuve de mastery recalculable et dépendances d'objectifs
-- ---------------------------------------------------------------------------
CREATE TABLE mastery_evidence (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    objective_id            uuid NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
    assessment_answer_id    uuid REFERENCES assessment_answers(id) ON DELETE SET NULL,
    tutor_session_id        uuid REFERENCES tutor_sessions(id) ON DELETE SET NULL,
    question_fingerprint    char(64) NOT NULL,
    evidence_source         varchar(32) NOT NULL CHECK (evidence_source IN (
                                'diagnostic','quiz','independent_practice','tutor_guided','teacher_grade'
                            )),
    score_ratio             numeric(6,5) NOT NULL CHECK (score_ratio BETWEEN 0 AND 1),
    difficulty_weight       numeric(5,3) NOT NULL DEFAULT 1.0 CHECK (difficulty_weight > 0),
    assistance_factor       numeric(5,3) NOT NULL DEFAULT 1.0 CHECK (assistance_factor BETWEEN 0 AND 1),
    source_weight           numeric(5,3) NOT NULL DEFAULT 1.0 CHECK (source_weight > 0),
    occurred_at             timestamptz NOT NULL DEFAULT now(),
    algorithm_version       varchar(32) NOT NULL DEFAULT 'mastery-v1',
    idempotency_key          varchar(200) UNIQUE,
    metadata                jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_mastery_evidence_user_objective_time
    ON mastery_evidence(user_id, objective_id, occurred_at DESC);
CREATE INDEX idx_mastery_evidence_question
    ON mastery_evidence(user_id, objective_id, question_fingerprint);

ALTER TABLE learner_mastery
    ADD COLUMN mastery_state varchar(24) NOT NULL DEFAULT 'not_assessed'
    CHECK (mastery_state IN ('not_assessed','to_review','in_progress','mastered','revalidate'));
ALTER TABLE learner_mastery
    ADD COLUMN effective_evidence_weight numeric(10,4) NOT NULL DEFAULT 0
    CHECK (effective_evidence_weight >= 0);
ALTER TABLE learner_mastery
    ADD COLUMN algorithm_version varchar(32) NOT NULL DEFAULT 'mastery-v1';
ALTER TABLE learner_mastery
    ADD COLUMN last_calculated_at timestamptz;

-- Les scores hérités sans evidence détaillée ne sont pas certifiés par mastery-v1.
UPDATE learner_mastery
SET mastery_state = 'revalidate',
    effective_evidence_weight = 0,
    algorithm_version = 'legacy-unverified'
WHERE evidence_count > 0 OR mastery_score > 0;

CREATE TABLE learning_objective_prerequisites (
    objective_id             uuid NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
    prerequisite_objective_id uuid NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
    created_at               timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (objective_id, prerequisite_objective_id),
    CHECK (objective_id <> prerequisite_objective_id)
);
CREATE INDEX idx_objective_prereq_reverse
    ON learning_objective_prerequisites(prerequisite_objective_id);
-- Le contrôle des cycles (DAG) est réalisé dans le service de gestion des objectifs.

-- ---------------------------------------------------------------------------
-- 7. Consentements parentaux traçables
-- ---------------------------------------------------------------------------
CREATE TABLE guardian_consents (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    learner_guardian_id     uuid NOT NULL REFERENCES learner_guardians(id) ON DELETE CASCADE,
    consent_scope           varchar(64) NOT NULL CHECK (consent_scope IN (
                                'account','learning_content','ai_processing','analytics','all_required'
                            )),
    notice_version          varchar(40) NOT NULL,
    consent_status          varchar(20) NOT NULL CHECK (consent_status IN ('pending','granted','denied','revoked','expired')),
    verification_method     varchar(40),
    evidence_reference_hash char(64),
    granted_at              timestamptz,
    revoked_at              timestamptz,
    created_at              timestamptz NOT NULL DEFAULT now(),
    CHECK (revoked_at IS NULL OR granted_at IS NOT NULL),
    CHECK (consent_status <> 'granted' OR (granted_at IS NOT NULL AND verification_method IS NOT NULL AND evidence_reference_hash IS NOT NULL)),
    CHECK (consent_status <> 'revoked' OR revoked_at IS NOT NULL)
);
CREATE INDEX idx_guardian_consents_link_status
    ON guardian_consents(learner_guardian_id, consent_status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 8. Index et contraintes d'exploitation
-- ---------------------------------------------------------------------------
CREATE INDEX idx_resource_versions_resource_created
    ON resource_versions(resource_id, version_no DESC);
CREATE INDEX idx_resource_versions_status
    ON resource_versions(processing_status, created_at);
CREATE INDEX idx_resource_pages_version_page
    ON resource_pages(resource_version_id, page_number);
CREATE INDEX idx_resource_chunks_version_chunk
    ON resource_chunks(resource_version_id, chunk_index);
CREATE INDEX idx_jobs_version_status
    ON processing_jobs(resource_version_id, status, priority, queued_at);

-- ---------------------------------------------------------------------------
-- 9. RLS : claims de session et politiques de base
-- IMPORTANT : le rôle applicatif doit être distinct du propriétaire des tables,
-- ne pas posséder BYPASSRLS et ne pas pouvoir désactiver les policies.
-- L'API pose ces GUC avec SET LOCAL uniquement après validation JWT + membership.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.current_org_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT nullif(current_setting('app.org_id', true), '')::uuid
$$;

-- Activation + FORCE RLS sur toutes les tables contenant des données applicatives.
ALTER TABLE users ENABLE ROW LEVEL SECURITY; ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE user_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY; ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY; ALTER TABLE organization_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE learner_guardians ENABLE ROW LEVEL SECURITY; ALTER TABLE learner_guardians FORCE ROW LEVEL SECURITY;
ALTER TABLE guardian_consents ENABLE ROW LEVEL SECURITY; ALTER TABLE guardian_consents FORCE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY; ALTER TABLE courses FORCE ROW LEVEL SECURITY;
ALTER TABLE course_memberships ENABLE ROW LEVEL SECURITY; ALTER TABLE course_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE course_modules ENABLE ROW LEVEL SECURITY; ALTER TABLE course_modules FORCE ROW LEVEL SECURITY;
ALTER TABLE learning_objectives ENABLE ROW LEVEL SECURITY; ALTER TABLE learning_objectives FORCE ROW LEVEL SECURITY;
ALTER TABLE concepts ENABLE ROW LEVEL SECURITY; ALTER TABLE concepts FORCE ROW LEVEL SECURITY;
ALTER TABLE objective_concepts ENABLE ROW LEVEL SECURITY; ALTER TABLE objective_concepts FORCE ROW LEVEL SECURITY;
ALTER TABLE learning_objective_prerequisites ENABLE ROW LEVEL SECURITY; ALTER TABLE learning_objective_prerequisites FORCE ROW LEVEL SECURITY;
ALTER TABLE learning_resources ENABLE ROW LEVEL SECURITY; ALTER TABLE learning_resources FORCE ROW LEVEL SECURITY;
ALTER TABLE resource_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE resource_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE resource_pages ENABLE ROW LEVEL SECURITY; ALTER TABLE resource_pages FORCE ROW LEVEL SECURITY;
ALTER TABLE resource_chunks ENABLE ROW LEVEL SECURITY; ALTER TABLE resource_chunks FORCE ROW LEVEL SECURITY;
ALTER TABLE resource_chunk_blocks ENABLE ROW LEVEL SECURITY; ALTER TABLE resource_chunk_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE source_blocks ENABLE ROW LEVEL SECURITY; ALTER TABLE source_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE transcript_segments ENABLE ROW LEVEL SECURITY; ALTER TABLE transcript_segments FORCE ROW LEVEL SECURITY;
ALTER TABLE resource_concepts ENABLE ROW LEVEL SECURITY; ALTER TABLE resource_concepts FORCE ROW LEVEL SECURITY;
ALTER TABLE processing_jobs ENABLE ROW LEVEL SECURITY; ALTER TABLE processing_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY; ALTER TABLE conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY; ALTER TABLE messages FORCE ROW LEVEL SECURITY;
ALTER TABLE message_citations ENABLE ROW LEVEL SECURITY; ALTER TABLE message_citations FORCE ROW LEVEL SECURITY;
ALTER TABLE tutor_sessions ENABLE ROW LEVEL SECURITY; ALTER TABLE tutor_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE learner_mastery ENABLE ROW LEVEL SECURITY; ALTER TABLE learner_mastery FORCE ROW LEVEL SECURITY;
ALTER TABLE mastery_evidence ENABLE ROW LEVEL SECURITY; ALTER TABLE mastery_evidence FORCE ROW LEVEL SECURITY;
ALTER TABLE assessments ENABLE ROW LEVEL SECURITY; ALTER TABLE assessments FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment_items ENABLE ROW LEVEL SECURITY; ALTER TABLE assessment_items FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment_choices ENABLE ROW LEVEL SECURITY; ALTER TABLE assessment_choices FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempts ENABLE ROW LEVEL SECURITY; ALTER TABLE assessment_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment_answers ENABLE ROW LEVEL SECURITY; ALTER TABLE assessment_answers FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY; ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY; ALTER TABLE usage_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY; ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY; ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;

-- Identité
CREATE POLICY users_self ON users FOR ALL
    USING (id = app.current_user_id()) WITH CHECK (id = app.current_user_id());
CREATE POLICY user_profiles_self ON user_profiles FOR ALL
    USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
CREATE POLICY organizations_active ON organizations FOR SELECT
    USING (id = app.current_org_id() OR created_by = app.current_user_id());
CREATE POLICY organizations_creator_insert ON organizations FOR INSERT
    WITH CHECK (created_by = app.current_user_id());
CREATE POLICY organizations_creator_write ON organizations FOR UPDATE
    USING (created_by = app.current_user_id()) WITH CHECK (created_by = app.current_user_id());

-- Les appartenances sont en lecture pour l'utilisateur ; les mutations sont
-- réservées au rôle app_admin après vérification RBAC par le service d'identité.
CREATE POLICY org_memberships_read ON organization_memberships FOR SELECT
    USING (user_id = app.current_user_id() OR organization_id = app.current_org_id());
CREATE POLICY org_memberships_admin_write ON organization_memberships FOR ALL
    USING (current_user = 'app_admin' AND organization_id = app.current_org_id())
    WITH CHECK (current_user = 'app_admin' AND organization_id = app.current_org_id());

CREATE POLICY learner_guardians_related ON learner_guardians FOR SELECT
    USING (guardian_user_id = app.current_user_id() OR learner_user_id = app.current_user_id());
CREATE POLICY learner_guardians_pending_insert ON learner_guardians FOR INSERT
    WITH CHECK (guardian_user_id = app.current_user_id() AND authorization_status = 'pending');
CREATE POLICY learner_guardians_revoke ON learner_guardians FOR UPDATE
    USING (guardian_user_id = app.current_user_id() AND authorization_status = 'active')
    WITH CHECK (guardian_user_id = app.current_user_id() AND authorization_status = 'revoked');
CREATE POLICY guardian_consents_related_read ON guardian_consents FOR SELECT
    USING (EXISTS (
        SELECT 1 FROM learner_guardians lg
        WHERE lg.id = learner_guardian_id
          AND (lg.guardian_user_id = app.current_user_id() OR lg.learner_user_id = app.current_user_id())
    ));
CREATE POLICY guardian_consents_guardian_write ON guardian_consents FOR INSERT
    WITH CHECK (EXISTS (
        SELECT 1 FROM learner_guardians lg
        WHERE lg.id = learner_guardian_id AND lg.guardian_user_id = app.current_user_id()
    ));
CREATE POLICY guardian_consents_guardian_update ON guardian_consents FOR UPDATE
    USING (EXISTS (
        SELECT 1 FROM learner_guardians lg
        WHERE lg.id = learner_guardian_id AND lg.guardian_user_id = app.current_user_id()
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM learner_guardians lg
        WHERE lg.id = learner_guardian_id AND lg.guardian_user_id = app.current_user_id()
    ));

-- Cours : propriétaire, cours partagés au niveau de l'organisation ou cours publics.
-- Un cours privé reste visible par son propriétaire uniquement au MVP.
CREATE POLICY courses_shared_read ON courses FOR SELECT
    USING (
        owner_user_id = app.current_user_id()
        OR visibility = 'public'
        OR (visibility = 'organization' AND organization_id = app.current_org_id())
    );
CREATE POLICY courses_owner_write ON courses FOR ALL
    USING (owner_user_id = app.current_user_id())
    WITH CHECK (owner_user_id = app.current_user_id());
-- Un utilisateur lit toujours sa propre appartenance. Le propriétaire du cours
-- et les membres de l'organisation d'un cours partage voient le roster ; un visiteur
-- d'un cours public ne reçoit pas la liste des identifiants de ses apprenants.
CREATE POLICY course_memberships_read ON course_memberships FOR SELECT
    USING (
        user_id = app.current_user_id()
        OR EXISTS (
            SELECT 1 FROM courses c
            WHERE c.id = course_id
              AND (
                  c.owner_user_id = app.current_user_id()
                  OR (c.visibility = 'organization'
                      AND c.organization_id = app.current_org_id())
              )
        )
    );
CREATE POLICY course_memberships_admin_write ON course_memberships FOR ALL
    USING (current_user = 'app_admin' AND EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id))
    WITH CHECK (current_user = 'app_admin' AND EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id));

CREATE POLICY course_modules_read ON course_modules FOR SELECT
    USING (EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id));
CREATE POLICY course_modules_owner_worker_write ON course_modules FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM courses c
        WHERE c.id = course_id AND c.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM courses c
        WHERE c.id = course_id AND c.owner_user_id = app.current_user_id()));
CREATE POLICY learning_objectives_read ON learning_objectives FOR SELECT
    USING (EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id));
CREATE POLICY learning_objectives_owner_worker_write ON learning_objectives FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM courses c
        WHERE c.id = course_id AND c.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM courses c
        WHERE c.id = course_id AND c.owner_user_id = app.current_user_id()));
CREATE POLICY concepts_read_only ON concepts FOR SELECT USING (true);
CREATE POLICY objective_concepts_read ON objective_concepts FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_objectives lo WHERE lo.id = objective_id));
CREATE POLICY objective_concepts_owner_write ON objective_concepts FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (
        SELECT 1 FROM learning_objectives lo JOIN courses c ON c.id = lo.course_id
        WHERE lo.id = objective_id AND c.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (
        SELECT 1 FROM learning_objectives lo JOIN courses c ON c.id = lo.course_id
        WHERE lo.id = objective_id AND c.owner_user_id = app.current_user_id()));
CREATE POLICY objective_prerequisites_read ON learning_objective_prerequisites FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_objectives lo WHERE lo.id = objective_id));
CREATE POLICY objective_prerequisites_owner_write ON learning_objective_prerequisites FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (
        SELECT 1 FROM learning_objectives lo JOIN courses c ON c.id = lo.course_id
        WHERE lo.id = objective_id AND c.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (
        SELECT 1 FROM learning_objectives lo JOIN courses c ON c.id = lo.course_id
        WHERE lo.id = objective_id AND c.owner_user_id = app.current_user_id()));

-- Ressources : is_private est respecté. Les objets dérivés héritent du droit
-- de lecture du parent ; seules le propriétaire et la file de traitement écrivent.
CREATE POLICY learning_resources_read ON learning_resources FOR SELECT
    USING (
        current_user = 'app_worker'
        OR owner_user_id = app.current_user_id()
        OR (is_private = false AND (
            organization_id = app.current_org_id()
            OR (course_id IS NOT NULL AND EXISTS (SELECT 1 FROM courses c WHERE c.id = course_id))
        ))
    );
CREATE POLICY learning_resources_owner_worker_write ON learning_resources FOR ALL
    USING (current_user = 'app_worker' OR owner_user_id = app.current_user_id())
    WITH CHECK (current_user = 'app_worker' OR owner_user_id = app.current_user_id());

CREATE POLICY resource_versions_read ON resource_versions FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_resources lr WHERE lr.id = resource_id));
CREATE POLICY resource_versions_owner_worker_write ON resource_versions FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY resource_pages_read ON resource_pages FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_resources lr WHERE lr.id = resource_id));
CREATE POLICY resource_pages_owner_worker_write ON resource_pages FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY resource_chunks_read ON resource_chunks FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_resources lr WHERE lr.id = resource_id));
CREATE POLICY resource_chunks_owner_worker_write ON resource_chunks FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY processing_jobs_read ON processing_jobs FOR SELECT
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr WHERE lr.id = resource_id));
CREATE POLICY processing_jobs_owner_worker_write ON processing_jobs FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY source_blocks_read ON source_blocks FOR SELECT
    USING (EXISTS (SELECT 1 FROM resource_versions rv WHERE rv.id = resource_version_id));
CREATE POLICY source_blocks_owner_worker_write ON source_blocks FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_versions rv
        JOIN learning_resources lr ON lr.id = rv.resource_id
        WHERE rv.id = resource_version_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_versions rv
        JOIN learning_resources lr ON lr.id = rv.resource_id
        WHERE rv.id = resource_version_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY chunk_blocks_read ON resource_chunk_blocks FOR SELECT
    USING (EXISTS (SELECT 1 FROM resource_chunks rc WHERE rc.id = chunk_id));
CREATE POLICY chunk_blocks_owner_worker_write ON resource_chunk_blocks FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_chunks rc
        JOIN learning_resources lr ON lr.id = rc.resource_id
        WHERE rc.id = chunk_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_chunks rc
        JOIN learning_resources lr ON lr.id = rc.resource_id
        WHERE rc.id = chunk_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY transcript_segments_read ON transcript_segments FOR SELECT
    USING (EXISTS (SELECT 1 FROM resource_versions rv WHERE rv.id = resource_version_id));
CREATE POLICY transcript_segments_owner_worker_write ON transcript_segments FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_versions rv
        JOIN learning_resources lr ON lr.id = rv.resource_id
        WHERE rv.id = resource_version_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM resource_versions rv
        JOIN learning_resources lr ON lr.id = rv.resource_id
        WHERE rv.id = resource_version_id AND lr.owner_user_id = app.current_user_id()));

CREATE POLICY resource_concepts_read ON resource_concepts FOR SELECT
    USING (EXISTS (SELECT 1 FROM learning_resources lr WHERE lr.id = resource_id));
CREATE POLICY resource_concepts_owner_worker_write ON resource_concepts FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM learning_resources lr
        WHERE lr.id = resource_id AND lr.owner_user_id = app.current_user_id()));

-- Conversations: l'utilisateur ne peut intervenir que dans ses conversations.
CREATE POLICY conversations_owner ON conversations FOR ALL
    USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
CREATE POLICY messages_owner ON messages FOR ALL
    USING (EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id AND c.user_id = app.current_user_id()))
    WITH CHECK (EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id AND c.user_id = app.current_user_id()));
CREATE POLICY citations_owner ON message_citations FOR ALL
    USING (EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE m.id = message_id AND c.user_id = app.current_user_id()))
    WITH CHECK (EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE m.id = message_id AND c.user_id = app.current_user_id()));
CREATE POLICY tutor_sessions_owner ON tutor_sessions FOR ALL
    USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());

-- Mastery : apprenant, responsable autorisé ou enseignant membre du cours en lecture.
-- La mise à jour des scores est réservée à la pipeline de scoring app_worker.
CREATE POLICY learner_mastery_read ON learner_mastery FOR SELECT
    USING (
        user_id = app.current_user_id()
        OR EXISTS (
            SELECT 1 FROM learner_guardians lg
            JOIN guardian_consents gc ON gc.learner_guardian_id = lg.id
            WHERE lg.learner_user_id = user_id
              AND lg.guardian_user_id = app.current_user_id()
              AND lg.authorization_status = 'active'
              AND gc.consent_status = 'granted' AND gc.revoked_at IS NULL
              AND gc.consent_scope IN ('learning_content','all_required')
        )
        OR EXISTS (SELECT 1 FROM learning_objectives lo JOIN course_memberships cm ON cm.course_id = lo.course_id
            WHERE lo.id = objective_id AND cm.user_id = app.current_user_id() AND cm.course_role = 'teacher')
    );
CREATE POLICY learner_mastery_worker_write ON learner_mastery FOR ALL
    USING (current_user = 'app_worker') WITH CHECK (current_user = 'app_worker');
CREATE POLICY mastery_evidence_read ON mastery_evidence FOR SELECT
    USING (
        user_id = app.current_user_id()
        OR EXISTS (
            SELECT 1 FROM learner_guardians lg
            JOIN guardian_consents gc ON gc.learner_guardian_id = lg.id
            WHERE lg.learner_user_id = user_id
              AND lg.guardian_user_id = app.current_user_id()
              AND lg.authorization_status = 'active'
              AND gc.consent_status = 'granted' AND gc.revoked_at IS NULL
              AND gc.consent_scope IN ('learning_content','all_required')
        )
        OR EXISTS (SELECT 1 FROM learning_objectives lo JOIN course_memberships cm ON cm.course_id = lo.course_id
            WHERE lo.id = objective_id AND cm.user_id = app.current_user_id() AND cm.course_role = 'teacher')
    );
CREATE POLICY mastery_evidence_worker_write ON mastery_evidence FOR ALL
    USING (current_user = 'app_worker') WITH CHECK (current_user = 'app_worker');

-- Évaluations : le créateur (enseignant) publie ; l'apprenant ne peut créer
-- qu'une tentative en cours et soumettre ses propres réponses.
CREATE POLICY assessments_read ON assessments FOR SELECT
    USING (
        current_user = 'app_worker'
        OR created_by = app.current_user_id()
        OR (published_at IS NOT NULL AND course_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM courses c WHERE c.id = course_id
        ))
    );
CREATE POLICY assessments_creator_worker_write ON assessments FOR ALL
    USING (current_user = 'app_worker' OR created_by = app.current_user_id())
    WITH CHECK (current_user = 'app_worker' OR created_by = app.current_user_id());
CREATE POLICY assessment_items_read ON assessment_items FOR SELECT
    USING (EXISTS (SELECT 1 FROM assessments a WHERE a.id = assessment_id));
CREATE POLICY assessment_items_creator_worker_write ON assessment_items FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM assessments a
        WHERE a.id = assessment_id AND a.created_by = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM assessments a
        WHERE a.id = assessment_id AND a.created_by = app.current_user_id()));
CREATE POLICY assessment_choices_read ON assessment_choices FOR SELECT
    USING (EXISTS (SELECT 1 FROM assessment_items ai WHERE ai.id = item_id));
CREATE POLICY assessment_choices_creator_worker_write ON assessment_choices FOR ALL
    USING (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM assessment_items ai
        JOIN assessments a ON a.id = ai.assessment_id
        WHERE ai.id = item_id AND a.created_by = app.current_user_id()))
    WITH CHECK (current_user = 'app_worker' OR EXISTS (SELECT 1 FROM assessment_items ai
        JOIN assessments a ON a.id = ai.assessment_id
        WHERE ai.id = item_id AND a.created_by = app.current_user_id()));
CREATE POLICY assessment_attempts_owner_read ON assessment_attempts FOR SELECT
    USING (user_id = app.current_user_id());
CREATE POLICY assessment_attempts_owner_insert ON assessment_attempts FOR INSERT
    WITH CHECK (
        user_id = app.current_user_id() AND status = 'in_progress' AND score IS NULL
        AND EXISTS (SELECT 1 FROM assessments a
            WHERE a.id = assessment_id AND a.published_at IS NOT NULL)
    );
CREATE POLICY assessment_attempts_owner_submit ON assessment_attempts FOR UPDATE
    USING (user_id = app.current_user_id() AND status = 'in_progress')
    WITH CHECK (user_id = app.current_user_id() AND status IN ('submitted','abandoned'));
CREATE POLICY assessment_attempts_worker_write ON assessment_attempts FOR ALL
    USING (current_user = 'app_worker') WITH CHECK (current_user = 'app_worker');
CREATE POLICY assessment_answers_owner_read ON assessment_answers FOR SELECT
    USING (EXISTS (SELECT 1 FROM assessment_attempts aa
        WHERE aa.id = attempt_id AND aa.user_id = app.current_user_id()));
CREATE POLICY assessment_answers_owner_insert ON assessment_answers FOR INSERT
    WITH CHECK (EXISTS (SELECT 1 FROM assessment_attempts aa
        JOIN assessment_items ai ON ai.assessment_id = aa.assessment_id
        WHERE aa.id = attempt_id AND aa.user_id = app.current_user_id()
          AND aa.status = 'in_progress' AND ai.id = item_id));
CREATE POLICY assessment_answers_owner_update ON assessment_answers FOR UPDATE
    USING (EXISTS (SELECT 1 FROM assessment_attempts aa
        WHERE aa.id = attempt_id AND aa.user_id = app.current_user_id()
          AND aa.status = 'in_progress'))
    WITH CHECK (EXISTS (SELECT 1 FROM assessment_attempts aa
        WHERE aa.id = attempt_id AND aa.user_id = app.current_user_id()
          AND aa.status = 'in_progress'));
CREATE POLICY assessment_answers_worker_write ON assessment_answers FOR ALL
    USING (current_user = 'app_worker') WITH CHECK (current_user = 'app_worker');

-- Facturation et notifications ; les événements de consommation et scoring sont écrits par workers.
CREATE POLICY subscriptions_owner_read ON subscriptions FOR SELECT
    USING (user_id = app.current_user_id());
CREATE POLICY usage_ledger_owner_read ON usage_ledger FOR SELECT
    USING (user_id = app.current_user_id());
CREATE POLICY usage_ledger_worker_insert ON usage_ledger FOR INSERT
    WITH CHECK (current_user = 'app_worker');
CREATE POLICY notifications_owner ON notifications FOR ALL
    USING (current_user = 'app_worker' OR user_id = app.current_user_id())
    WITH CHECK (current_user = 'app_worker' OR user_id = app.current_user_id());
CREATE POLICY audit_events_actor_insert ON audit_events FOR INSERT
    WITH CHECK (actor_user_id = app.current_user_id() OR current_user = 'app_admin' OR current_user = 'app_worker');
CREATE POLICY audit_events_actor_read ON audit_events FOR SELECT
    USING (actor_user_id = app.current_user_id());

-- Séparation des clés de correction : le rôle API ne lit jamais les réponses
-- attendues, les rubriques privées ni les commentaires de correction avant notation.
-- Les rôles app_runtime et app_worker doivent exister avant l'application de cette migration.
REVOKE ALL ON TABLE assessments, assessment_items, assessment_choices,
    assessment_attempts, assessment_answers FROM PUBLIC, app_runtime;
GRANT SELECT (id, course_id, created_by, title, description, assessment_kind,
    difficulty, published_at, created_at) ON assessments TO app_runtime;
GRANT SELECT (id, assessment_id, question_type, prompt, points, sort_order)
    ON assessment_items TO app_runtime;
GRANT SELECT (id, item_id, choice_text, sort_order)
    ON assessment_choices TO app_runtime;
GRANT SELECT (id, assessment_id, user_id, status, score, max_score,
    started_at, submitted_at, graded_at) ON assessment_attempts TO app_runtime;
GRANT INSERT (assessment_id, user_id, status) ON assessment_attempts TO app_runtime;
GRANT UPDATE (status, submitted_at) ON assessment_attempts TO app_runtime;
GRANT SELECT (id, attempt_id, item_id, answer_payload, answered_at)
    ON assessment_answers TO app_runtime;
GRANT INSERT (attempt_id, item_id, answer_payload) ON assessment_answers TO app_runtime;
GRANT UPDATE (answer_payload, answered_at) ON assessment_answers TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON assessments, assessment_items, assessment_choices,
    assessment_attempts, assessment_answers TO app_worker;

-- Rôles à créer dans l'IaC :
-- app_runtime : API, claims requis, RLS active, aucun BYPASSRLS, pas propriétaire.
-- app_worker  : workers privés (ingestion/scoring), politiques explicites ci-dessus,
--               jamais exposé au navigateur et accès réseau limité aux files et DB.
-- app_admin   : administration des appartenances, après contrôle RBAC côté service.
-- Les changements de rôle, migrations et opérations break-glass restent audités.
-- Les droits de colonnes sensibles (users.status, users.email_verified_at, etc.)
-- doivent être retirés du rôle app_runtime et accordés au seul service d'identité.

COMMIT;

-- ---------------------------------------------------------------------------
-- Après migration (opérations obligatoires hors transaction applicative) :
-- 1) Rejouer l'ingestion des ressources legacy pour créer source_blocks et
--    resource_chunk_blocks ; laisser source_mapping_status=legacy_unmapped sinon.
-- 2) Re-embedder les resource_chunks dont embedding_space_id='legacy-unverified-1536'.
-- 3) Le worker v2 doit écrire embedding_space_id='openai:text-embedding-3-small:1536:v1'.
-- 4) Pour chaque requête, après validation JWT + appartenance, ouvrir une transaction
--    et exécuter set_config('app.user_id', uuid, true) et set_config('app.org_id', uuid, true).
-- 5) Tester chaque policy avec au moins deux utilisateurs et deux organisations.
-- 6) Vérifier avec le rôle app_runtime (non propriétaire, NOBYPASSRLS) que les policies
--    s'appliquent ; ne jamais valider RLS avec le rôle propriétaire/superuser.
-- 7) Avant production, tester cette migration sur une copie anonymisée de la base,
--    mesurer locks/durée et planifier un backfill sans interruption.
