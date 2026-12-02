"""Scheduled worker maintenance for cognitive brain (never exposed over public HTTP)."""

from __future__ import annotations

import logging
from typing import Dict

from app.core.db import db_transaction

logger = logging.getLogger("apm.worker.brain_maintenance")


def run_brain_maintenance_cycle() -> Dict[str, int]:
    """Expire overdue compositions, prune expired semantic cache, and reclaim stale job leases."""
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE exam_compositions
                SET status = 'expired', updated_at = now()
                WHERE status = 'in_progress'
                  AND deadline_at IS NOT NULL
                  AND deadline_at < now()
                """
            )
            expired_compositions = max(0, int(cur.rowcount or 0))

            cur.execute("DELETE FROM semantic_cache WHERE expires_at < now()")
            purged_semantic_cache = max(0, int(cur.rowcount or 0))

            cur.execute(
                """
                UPDATE processing_jobs
                SET status = 'failed',
                    lease_expires_at = NULL,
                    next_retry_at = now() + interval '15 seconds',
                    error_message = COALESCE(error_message, 'Worker lease expired')
                WHERE status = 'running'
                  AND lease_expires_at IS NOT NULL
                  AND lease_expires_at < now()
                """
            )
            reclaimed_stale_jobs = max(0, int(cur.rowcount or 0))

    summary = {
        "expired_compositions": expired_compositions,
        "purged_semantic_cache": purged_semantic_cache,
        "reclaimed_stale_jobs": reclaimed_stale_jobs,
    }
    logger.info("Brain maintenance cycle finished: %s", summary)
    return summary
