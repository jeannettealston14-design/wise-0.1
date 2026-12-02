-- ============================================================================
-- 004_v2_1_security_hardening.sql
-- Migration additive v2.1 : verrouillage anti-brute-force (login) et
-- verification par code pour la liaison responsable-apprenant (F-017).
-- Pre-requis : 000 -> 001 -> 002 -> 003 deja appliques.
-- ============================================================================

BEGIN;

-- 1. Anti-brute-force sur users (lecture/ecriture reservee a app_admin)
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until timestamptz;

-- 2. Verification explicite par code pour la liaison responsable-apprenant (F-017)
ALTER TABLE learner_guardians
    ADD COLUMN IF NOT EXISTS verification_code_hash char(64),
    ADD COLUMN IF NOT EXISTS verification_expires_at timestamptz;

-- 3. Verification que RLS + FORCE RLS restent actifs sur 100% des tables public
DO $$
DECLARE
    missing_rls text;
BEGIN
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

-- 4. Reaffirmation des privileges moindre-privilege sur les tables modifiees
REVOKE ALL ON users FROM app_runtime;
GRANT SELECT (id, email, status, email_verified_at, last_login_at, created_at, updated_at, deleted_at, purge_after)
    ON users TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON learner_guardians TO app_runtime;
GRANT SELECT ON users, learner_guardians TO app_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON users, learner_guardians TO app_admin;

COMMIT;
