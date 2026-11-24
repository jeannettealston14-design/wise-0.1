-- =============================================================================
-- AGENT PEDAGOGIQUE MULTIMODAL - PostgreSQL MPD v1.0
-- Cible : PostgreSQL 16+ ; extension pgvector requise pour la recherche vectorielle.
-- Hypothese : vecteurs d'embedding de 1536 dimensions. Adapter cette dimension
-- au modele d'embedding choisi AVANT toute insertion de donnees.
-- Migration initiale pour une base neuve (ne pas rejouer tel quel sur une base existante).
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE account_status AS ENUM ('pending', 'active', 'suspended', 'deleted');
CREATE TYPE organization_type AS ENUM ('school', 'university', 'training_center', 'company', 'family', 'other');
CREATE TYPE resource_type AS ENUM ('pdf', 'docx', 'pptx', 'xlsx', 'image', 'audio', 'video', 'text', 'url');
CREATE TYPE resource_status AS ENUM ('uploaded', 'scanning', 'queued', 'processing', 'indexed', 'failed', 'archived');
CREATE TYPE job_status AS ENUM ('queued', 'running', 'succeeded', 'failed', 'cancelled');
CREATE TYPE message_role AS ENUM ('system', 'user', 'assistant', 'tool');
CREATE TYPE tutor_mode AS ENUM ('explain', 'guided_practice', 'revision', 'exam_prep', 'socratic', 'document_qa');
CREATE TYPE assessment_kind AS ENUM ('quiz', 'homework', 'exam', 'flashcards', 'diagnostic');
CREATE TYPE question_type AS ENUM ('single_choice', 'multiple_choice', 'true_false', 'short_answer', 'long_answer', 'numeric', 'matching', 'fill_blank');
CREATE TYPE attempt_status AS ENUM ('in_progress', 'submitted', 'graded', 'abandoned');

-- 1. Identite et organisations
CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           citext NOT NULL UNIQUE,
    password_hash   text,
    status          account_status NOT NULL DEFAULT 'pending',
    email_verified_at timestamptz,
    last_login_at   timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (
    user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    display_name        varchar(160) NOT NULL,
    avatar_storage_key  text,
    preferred_language  varchar(12) NOT NULL DEFAULT 'fr',
    education_level     varchar(80),
    country_code        char(2),
    timezone            varchar(64) NOT NULL DEFAULT 'Africa/Douala',
    accessibility_prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        varchar(200) NOT NULL,
    slug        varchar(180) NOT NULL UNIQUE,
    type        organization_type NOT NULL DEFAULT 'other',
    country_code char(2),
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_memberships (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_role     varchar(32) NOT NULL CHECK (member_role IN ('owner','admin','teacher','learner','guardian','support')),
    membership_status varchar(24) NOT NULL DEFAULT 'active' CHECK (membership_status IN ('invited','active','suspended','left')),
    joined_at       timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, user_id)
);

-- Relation explicite entre un responsable legal et un apprenant (utile pour les mineurs).
CREATE TABLE learner_guardians (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    guardian_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    learner_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    relationship_label  varchar(40) NOT NULL DEFAULT 'guardian',
    authorization_status varchar(24) NOT NULL DEFAULT 'pending' CHECK (authorization_status IN ('pending','active','revoked')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    CHECK (guardian_user_id <> learner_user_id),
    UNIQUE (guardian_user_id, learner_user_id)
);

-- 2. Cours et structure pedagogique
CREATE TABLE courses (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
    owner_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title           varchar(240) NOT NULL,
    description     text,
    subject         varchar(120),
    education_level varchar(80),
    language_code   varchar(12) NOT NULL DEFAULT 'fr',
    visibility      varchar(20) NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','organization','public')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE course_memberships (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_role varchar(20) NOT NULL CHECK (course_role IN ('teacher','learner','assistant')),
    joined_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (course_id, user_id)
);

CREATE TABLE course_modules (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    parent_id   uuid REFERENCES course_modules(id) ON DELETE SET NULL,
    title       varchar(240) NOT NULL,
    description text,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE learning_objectives (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id       uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title           varchar(240) NOT NULL,
    description     text,
    target_level    varchar(80),
    sort_order      integer NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE concepts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    label           varchar(240) NOT NULL,
    subject         varchar(120),
    education_level varchar(80),
    description     text,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE objective_concepts (
    objective_id uuid NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
    concept_id   uuid NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    PRIMARY KEY (objective_id, concept_id)
);

-- 3. Ressources pedagogiques et ingestion multimodale
CREATE TABLE learning_resources (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    organization_id     uuid REFERENCES organizations(id) ON DELETE SET NULL,
    course_id           uuid REFERENCES courses(id) ON DELETE SET NULL,
    module_id           uuid REFERENCES course_modules(id) ON DELETE SET NULL,
    resource_type       resource_type NOT NULL,
    processing_status   resource_status NOT NULL DEFAULT 'uploaded',
    title               varchar(300),
    original_filename   varchar(512) NOT NULL,
    mime_type           varchar(160) NOT NULL,
    storage_key         text NOT NULL UNIQUE,
    file_size_bytes     bigint NOT NULL CHECK (file_size_bytes >= 0),
    sha256              char(64),
    duration_ms         bigint CHECK (duration_ms IS NULL OR duration_ms >= 0),
    language_code       varchar(12),
    extracted_text      text,
    processing_error    text,
    is_private          boolean NOT NULL DEFAULT true,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE resource_pages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id     uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    page_number     integer,
    frame_number    integer,
    start_ms        bigint,
    end_ms          bigint,
    extracted_text  text,
    visual_summary  text,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CHECK (page_number IS NULL OR page_number > 0),
    CHECK (start_ms IS NULL OR start_ms >= 0),
    CHECK (end_ms IS NULL OR start_ms IS NULL OR end_ms >= start_ms)
);

CREATE UNIQUE INDEX uq_resource_page_number ON resource_pages(resource_id, page_number) WHERE page_number IS NOT NULL;
CREATE UNIQUE INDEX uq_resource_frame_number ON resource_pages(resource_id, frame_number) WHERE frame_number IS NOT NULL;

CREATE TABLE resource_chunks (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id     uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    page_id         uuid REFERENCES resource_pages(id) ON DELETE SET NULL,
    chunk_index     integer NOT NULL,
    chunk_text      text NOT NULL,
    token_count     integer,
    start_ms        bigint,
    end_ms          bigint,
    embedding_model varchar(160),
    embedding       vector(1536),
    search_vector   tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(chunk_text, ''))) STORED,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (resource_id, chunk_index),
    CHECK (chunk_index >= 0),
    CHECK (token_count IS NULL OR token_count >= 0)
);

CREATE TABLE resource_concepts (
    resource_id uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    concept_id  uuid NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    confidence  numeric(5,4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    PRIMARY KEY (resource_id, concept_id)
);

CREATE TABLE processing_jobs (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id     uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    job_type        varchar(48) NOT NULL CHECK (job_type IN ('virus_scan','extract_text','ocr','transcribe','video_frames','chunk','embed','index','full_pipeline')),
    status          job_status NOT NULL DEFAULT 'queued',
    priority        smallint NOT NULL DEFAULT 5 CHECK (priority BETWEEN 1 AND 10),
    attempt_count   integer NOT NULL DEFAULT 0,
    max_attempts    integer NOT NULL DEFAULT 5,
    idempotency_key varchar(200) UNIQUE,
    error_message   text,
    queued_at       timestamptz NOT NULL DEFAULT now(),
    started_at      timestamptz,
    finished_at     timestamptz
);

-- 4. Conversations, tutorat et provenance des reponses
CREATE TABLE conversations (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id           uuid REFERENCES courses(id) ON DELETE SET NULL,
    primary_resource_id uuid REFERENCES learning_resources(id) ON DELETE SET NULL,
    title               varchar(240),
    tutor_mode          tutor_mode NOT NULL DEFAULT 'document_qa',
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            message_role NOT NULL,
    content         text NOT NULL,
    message_status  varchar(20) NOT NULL DEFAULT 'complete' CHECK (message_status IN ('queued','streaming','complete','failed','cancelled')),
    model_provider  varchar(80),
    model_name      varchar(160),
    input_tokens    integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens   integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
    latency_ms      integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE message_citations (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id      uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    resource_id     uuid NOT NULL REFERENCES learning_resources(id) ON DELETE CASCADE,
    chunk_id        uuid REFERENCES resource_chunks(id) ON DELETE SET NULL,
    quote_text      text,
    page_number     integer,
    start_ms        bigint,
    end_ms          bigint,
    relevance_score numeric(8,6),
    citation_order  smallint NOT NULL DEFAULT 1,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CHECK (page_number IS NULL OR page_number > 0),
    CHECK (start_ms IS NULL OR start_ms >= 0),
    CHECK (end_ms IS NULL OR start_ms IS NULL OR end_ms >= start_ms)
);

CREATE TABLE tutor_sessions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id uuid NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
    course_id       uuid REFERENCES courses(id) ON DELETE SET NULL,
    mode            tutor_mode NOT NULL,
    learner_goal    text,
    started_at      timestamptz NOT NULL DEFAULT now(),
    ended_at        timestamptz
);

CREATE TABLE learner_mastery (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    objective_id        uuid NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
    mastery_score       numeric(5,2) NOT NULL DEFAULT 0 CHECK (mastery_score BETWEEN 0 AND 100),
    confidence_score    numeric(5,2) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 100),
    evidence_count      integer NOT NULL DEFAULT 0 CHECK (evidence_count >= 0),
    last_assessed_at    timestamptz,
    updated_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, objective_id)
);

-- 5. Evaluations, quiz et corrections
CREATE TABLE assessments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id       uuid REFERENCES courses(id) ON DELETE SET NULL,
    created_by      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    source_resource_id uuid REFERENCES learning_resources(id) ON DELETE SET NULL,
    title           varchar(240) NOT NULL,
    description     text,
    assessment_kind assessment_kind NOT NULL DEFAULT 'quiz',
    difficulty      varchar(24) NOT NULL DEFAULT 'intermediate' CHECK (difficulty IN ('beginner','intermediate','advanced','adaptive')),
    settings        jsonb NOT NULL DEFAULT '{}'::jsonb,
    published_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assessment_items (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id   uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    question_type   question_type NOT NULL,
    prompt          text NOT NULL,
    explanation     text,
    points          numeric(8,2) NOT NULL DEFAULT 1 CHECK (points >= 0),
    sort_order      integer NOT NULL DEFAULT 0,
    rubric          jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE assessment_choices (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id     uuid NOT NULL REFERENCES assessment_items(id) ON DELETE CASCADE,
    choice_text text NOT NULL,
    is_correct  boolean NOT NULL DEFAULT false,
    sort_order  integer NOT NULL DEFAULT 0
);

CREATE TABLE assessment_attempts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id   uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status          attempt_status NOT NULL DEFAULT 'in_progress',
    score           numeric(9,2),
    max_score       numeric(9,2),
    started_at      timestamptz NOT NULL DEFAULT now(),
    submitted_at    timestamptz,
    graded_at       timestamptz
);

CREATE TABLE assessment_answers (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id      uuid NOT NULL REFERENCES assessment_attempts(id) ON DELETE CASCADE,
    item_id         uuid NOT NULL REFERENCES assessment_items(id) ON DELETE CASCADE,
    answer_payload  jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_correct      boolean,
    awarded_points  numeric(8,2),
    feedback        text,
    answered_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (attempt_id, item_id)
);

-- 6. Facturation, consommation, notifications et audit
CREATE TABLE subscriptions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_code           varchar(64) NOT NULL,
    subscription_status varchar(24) NOT NULL CHECK (subscription_status IN ('trial','active','past_due','cancelled','expired')),
    billing_provider    varchar(64),
    external_reference  varchar(240),
    started_at          timestamptz NOT NULL DEFAULT now(),
    current_period_end  timestamptz
);
CREATE UNIQUE INDEX uq_subscription_external_ref ON subscriptions(billing_provider, external_reference) WHERE external_reference IS NOT NULL;

CREATE TABLE usage_ledger (
    id              bigserial PRIMARY KEY,
    user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
    operation       varchar(80) NOT NULL,
    provider        varchar(80),
    model_name      varchar(160),
    input_tokens    bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens   bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    duration_ms     bigint CHECK (duration_ms IS NULL OR duration_ms >= 0),
    estimated_cost_usd numeric(14,7),
    correlation_id  uuid,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category    varchar(64) NOT NULL,
    title       varchar(240) NOT NULL,
    body        text,
    payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
    read_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
    id              bigserial PRIMARY KEY,
    actor_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
    action          varchar(120) NOT NULL,
    entity_type     varchar(80) NOT NULL,
    entity_id       uuid,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- Index de navigation et de recherche
CREATE INDEX idx_org_memberships_user ON organization_memberships(user_id, membership_status);
CREATE INDEX idx_guardians_learner ON learner_guardians(learner_user_id, authorization_status);
CREATE INDEX idx_guardians_guardian ON learner_guardians(guardian_user_id, authorization_status);
CREATE INDEX idx_courses_org ON courses(organization_id);
CREATE INDEX idx_course_memberships_user ON course_memberships(user_id, course_id);
CREATE INDEX idx_modules_course_order ON course_modules(course_id, sort_order);
CREATE INDEX idx_resources_owner_created ON learning_resources(owner_user_id, created_at DESC);
CREATE INDEX idx_resources_course ON learning_resources(course_id, created_at DESC);
CREATE INDEX idx_resources_status ON learning_resources(processing_status, created_at);
CREATE INDEX idx_jobs_status_priority ON processing_jobs(status, priority, queued_at);
CREATE INDEX idx_pages_resource ON resource_pages(resource_id);
CREATE INDEX idx_chunks_resource ON resource_chunks(resource_id, chunk_index);
CREATE INDEX idx_chunks_search_vector ON resource_chunks USING gin(search_vector);
CREATE INDEX idx_chunks_embedding_hnsw ON resource_chunks USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX idx_conversations_user_updated ON conversations(user_id, updated_at DESC);
CREATE INDEX idx_messages_conversation_created ON messages(conversation_id, created_at);
CREATE INDEX idx_citations_message_order ON message_citations(message_id, citation_order);
CREATE INDEX idx_tutor_sessions_user_started ON tutor_sessions(user_id, started_at DESC);
CREATE INDEX idx_mastery_user ON learner_mastery(user_id, updated_at DESC);
CREATE INDEX idx_assessments_course ON assessments(course_id, created_at DESC);
CREATE INDEX idx_attempts_user_started ON assessment_attempts(user_id, started_at DESC);
CREATE INDEX idx_usage_user_created ON usage_ledger(user_id, created_at DESC);
CREATE INDEX idx_notifications_user_unread ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_audit_actor_created ON audit_events(actor_user_id, created_at DESC);

COMMIT;

-- Notes d'exploitation :
-- 1) Ne pas stocker les fichiers binaires dans PostgreSQL : utiliser un stockage objet prive.
-- 2) Utiliser un pooler de connexions (PgBouncer ou pool geré) et des timeouts par requete.
-- 3) Activer des politiques RLS apres definition de la strategie multi-tenant et des claims de session.
-- 4) Partitionner usage_ledger et audit_events par mois lorsque leur volume le justifie.
-- 5) Les embeddings ne sont pas universels : ne jamais melanger des dimensions/modeles differents
--    dans le meme index sans colonne/strategie de versionnement explicite.
-- 6) Les jobs doivent etre idempotents : la livraison d'une file standard peut etre au moins une fois.
