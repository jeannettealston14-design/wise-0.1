"""Standalone asynchronous worker process (SQS Standard + DLQ or PostgreSQL queue polling)."""

from __future__ import annotations

import logging
import random
import time

from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.observability import configure_logging
from app.ingestion.pipeline import process_ingestion_job

logger = logging.getLogger("apm.worker")


def poll_once() -> int:
    """Claim and process up to 5 queued jobs idempotently."""
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id FROM processing_jobs
                WHERE status = 'queued'
                   OR (status = 'failed' AND dead_lettered_at IS NULL AND attempt_count < max_attempts)
                ORDER BY priority ASC, queued_at ASC
                LIMIT 5
                """
            )
            job_ids = [str(r["id"]) for r in cur.fetchall()]

    processed = 0
    for jid in job_ids:
        try:
            res = process_ingestion_job(jid)
            logger.info("Job succeeded: %s", res)
            processed += 1
        except Exception as exc:
            logger.error("Job %s failed: %s", jid, exc)
    return processed


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    logger.info("Starting Agent Pedagogique Worker (queue_backend=%s)", settings.queue_backend)
    backoff = 1.0
    while True:
        try:
            count = poll_once()
            if count > 0:
                backoff = 1.0
            else:
                time.sleep(min(5.0, backoff + random.uniform(0.0, 0.5)))
                backoff = min(5.0, backoff * 1.2)
        except KeyboardInterrupt:
            logger.info("Worker shutting down cleanly.")
            break
        except Exception as exc:
            logger.exception("Worker loop error: %s", exc)
            time.sleep(min(10.0, backoff))
            backoff = min(10.0, backoff * 1.5)


if __name__ == "__main__":
    main()
