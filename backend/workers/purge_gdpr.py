"""GDPR 90-day operational purge worker (CDC §12.5).

Purges expired soft-deleted accounts (`status = 'deleted' AND purge_after <= now()`),
cleans up PII/user-owned records in DB first, and AFTER DB commit deletes private storage
objects across all versions without breaking shared course/assessment integrity.
"""

from __future__ import annotations

import json
import logging

from app.core.config import get_settings
from app.core.db import close_pools, db_transaction
from app.core.observability import configure_logging
from app.core.storage import get_storage

logger = logging.getLogger("apm.gdpr_purge")


def purge_expired_deleted_users() -> dict:
    """Purge all soft-deleted user accounts whose retention window has expired."""
    storage = get_storage()
    purged_count = 0
    anonymized_count = 0
    deleted_objects_total = 0

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id
                FROM users
                WHERE status = 'deleted'
                  AND purge_after IS NOT NULL
                  AND purge_after <= now()
                ORDER BY purge_after ASC
                """
            )
            expired_users = [str(r["id"]) for r in cur.fetchall()]

    for uid in expired_users:
        storage_keys: set[str] = set()
        with db_transaction(role="app_admin") as conn:
            with conn.cursor() as cur:
                # Only purge storage objects for PRIVATE resources (+ user avatar);
                # shared/org/public course materials may still be referenced by enrolled students.
                cur.execute(
                    """
                    SELECT storage_key
                    FROM learning_resources
                    WHERE owner_user_id = %s::uuid AND is_private = true
                    """,
                    (uid,),
                )
                for r in cur.fetchall():
                    if r.get("storage_key"):
                        storage_keys.add(str(r["storage_key"]))

                cur.execute(
                    """
                    SELECT rv.storage_key
                    FROM resource_versions rv
                    JOIN learning_resources lr ON lr.id = rv.resource_id
                    WHERE lr.owner_user_id = %s::uuid AND lr.is_private = true
                    """,
                    (uid,),
                )
                for r in cur.fetchall():
                    if r.get("storage_key"):
                        storage_keys.add(str(r["storage_key"]))

                cur.execute(
                    "SELECT avatar_storage_key FROM user_profiles WHERE user_id = %s::uuid",
                    (uid,),
                )
                prof = cur.fetchone()
                if prof and prof.get("avatar_storage_key"):
                    storage_keys.add(str(prof["avatar_storage_key"]))

                cur.execute(
                    """
                    SELECT csp.storage_key
                    FROM composition_submission_pages csp
                    JOIN exam_compositions ec ON ec.id = csp.composition_id
                    WHERE ec.user_id = %s::uuid
                    """,
                    (uid,),
                )
                for r in cur.fetchall():
                    if r.get("storage_key"):
                        storage_keys.add(str(r["storage_key"]))

        with db_transaction(role="app_worker") as wconn:
            with wconn.cursor() as wcur:
                wcur.execute(
                    "SELECT COUNT(*) AS created_assessments FROM assessments WHERE created_by = %s::uuid",
                    (uid,),
                )
                assess_row = wcur.fetchone() or {}
                created_assessments = int(assess_row.get("created_assessments") or 0)

        with db_transaction(role="app_admin") as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        (SELECT COUNT(*) FROM courses WHERE owner_user_id = %s::uuid) AS owned_courses,
                        (SELECT COUNT(*) FROM learning_resources WHERE owner_user_id = %s::uuid) AS owned_resources
                    """,
                    (uid, uid),
                )
                refs = cur.fetchone() or {}
                has_restrict_refs = (
                    int(refs.get("owned_courses") or 0) > 0
                    or int(refs.get("owned_resources") or 0) > 0
                    or created_assessments > 0
                )

        if has_restrict_refs:
            # Delete personal learner traces & subscriptions under app_worker (RLS + least-privilege)
            with db_transaction(role="app_worker") as wconn:
                with wconn.cursor() as wcur:
                    for stmt in (
                        "DELETE FROM composition_submission_pages WHERE composition_id IN (SELECT id FROM exam_compositions WHERE user_id = %s::uuid)",
                        "DELETE FROM exam_compositions WHERE user_id = %s::uuid",
                        "DELETE FROM learner_error_entries WHERE user_id = %s::uuid",
                        "DELETE FROM fsrs_flashcards WHERE user_id = %s::uuid",
                        "DELETE FROM study_schedule_slots WHERE user_id = %s::uuid",
                        "DELETE FROM study_sheets WHERE user_id = %s::uuid",
                        "DELETE FROM active_recall_sessions WHERE user_id = %s::uuid",
                        "DELETE FROM conversations WHERE user_id = %s::uuid",
                        "DELETE FROM notifications WHERE user_id = %s::uuid",
                        "DELETE FROM assessment_attempts WHERE user_id = %s::uuid",
                        "DELETE FROM mastery_evidence WHERE user_id = %s::uuid",
                        "DELETE FROM learner_mastery WHERE user_id = %s::uuid",
                        "DELETE FROM subscriptions WHERE user_id = %s::uuid",
                    ):
                        wcur.execute(stmt, (uid,))

        with db_transaction(role="app_admin") as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM user_refresh_tokens WHERE user_id = %s::uuid", (uid,))
                cur.execute(
                    "DELETE FROM learner_guardians WHERE guardian_user_id = %s::uuid OR learner_user_id = %s::uuid",
                    (uid, uid),
                )
                cur.execute("DELETE FROM organization_memberships WHERE user_id = %s::uuid", (uid,))
                cur.execute("DELETE FROM course_memberships WHERE user_id = %s::uuid", (uid,))

                if has_restrict_refs:
                    mode = "anonymized"
                    cur.execute(
                        """
                        UPDATE users
                        SET email = %s,
                            password_hash = NULL,
                            email_verification_token_hash = NULL,
                            password_reset_token_hash = NULL,
                            password_reset_expires_at = NULL,
                            failed_login_attempts = 0,
                            locked_until = NULL,
                            purge_after = NULL,
                            updated_at = now()
                        WHERE id = %s::uuid
                        """,
                        (f"purged-{uid}@deleted.invalid", uid),
                    )
                    cur.execute(
                        """
                        UPDATE user_profiles
                        SET display_name = 'Compte supprimé',
                            avatar_storage_key = NULL,
                            education_level = NULL,
                            country_code = NULL,
                            accessibility_prefs = '{}'::jsonb,
                            updated_at = now()
                        WHERE user_id = %s::uuid
                        """,
                        (uid,),
                    )
                    anonymized_count += 1
                else:
                    mode = "deleted"
                    cur.execute("DELETE FROM users WHERE id = %s::uuid", (uid,))
                    purged_count += 1

                cur.execute(
                    """
                    INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                    VALUES (NULL, 'gdpr.purge_executed', 'user', %s::uuid, %s::jsonb)
                    """,
                    (
                        uid,
                        json.dumps(
                            {
                                "purged_user_id": uid,
                                "mode": mode,
                                "pending_object_keys": len(storage_keys),
                            }
                        ),
                    ),
                )

        # Delete private objects (and all S3 versions) ONLY AFTER DB transaction commits cleanly.
        user_deleted_objects = 0
        for key in sorted(storage_keys):
            try:
                user_deleted_objects += storage.delete_object_all_versions(key)
            except Exception as exc:
                logger.warning("Failed deleting object %s during GDPR purge of %s: %s", key, uid, exc)
        deleted_objects_total += user_deleted_objects

    summary = {
        "expired_users": len(expired_users),
        "deleted_users": purged_count,
        "anonymized_users": anonymized_count,
        "deleted_objects": deleted_objects_total,
    }
    logger.info("GDPR purge completed: %s", summary)
    return summary


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    try:
        purge_expired_deleted_users()
    finally:
        close_pools()


if __name__ == "__main__":
    main()
