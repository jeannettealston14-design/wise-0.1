"""Standalone asynchronous worker process (SQS Standard + DLQ or PostgreSQL queue polling)."""

from __future__ import annotations

import json
import logging
import random
import signal
import threading

from app.core.config import get_settings
from app.core.db import close_pools, db_transaction
from app.core.observability import configure_logging
from app.document_analyst.extractor import ResourceValidationError
from app.ingestion.pipeline import process_ingestion_job

logger = logging.getLogger("apm.worker")

_shutdown_event = threading.Event()


def _handle_shutdown_signal(signum: int, _frame: object) -> None:
    logger.info("Received signal %s; initiating graceful worker shutdown.", signum)
    _shutdown_event.set()


def poll_db_once() -> int:
    """Atomically claim up to 5 queued/retryable/expired-lease jobs via FOR UPDATE SKIP LOCKED."""
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH claimed AS (
                    SELECT id
                    FROM processing_jobs
                    WHERE status = 'queued'
                       OR (
                           status = 'failed'
                           AND dead_lettered_at IS NULL
                           AND attempt_count < max_attempts
                           AND (next_retry_at IS NULL OR next_retry_at <= now())
                       )
                       OR (
                           status = 'running'
                           AND lease_expires_at IS NOT NULL
                           AND lease_expires_at < now()
                           AND dead_lettered_at IS NULL
                       )
                    ORDER BY priority ASC, queued_at ASC
                    LIMIT 5
                    FOR UPDATE SKIP LOCKED
                )
                UPDATE processing_jobs pj
                SET status = 'running',
                    started_at = COALESCE(pj.started_at, now()),
                    lease_expires_at = now() + interval '5 minutes',
                    updated_at = now()
                FROM claimed
                WHERE pj.id = claimed.id
                RETURNING pj.id
                """
            )
            job_ids = [str(r["id"]) for r in cur.fetchall()]

    processed = 0
    for jid in job_ids:
        if _shutdown_event.is_set():
            break
        try:
            res = process_ingestion_job(jid)
            logger.info("Job succeeded: %s", res)
            processed += 1
        except Exception as exc:
            logger.error("Job %s failed: %s", jid, exc)
            try:
                with db_transaction(role="app_worker") as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            UPDATE processing_jobs
                            SET lease_expires_at = NULL,
                                next_retry_at = now() + make_interval(secs => LEAST(300, 15 * GREATEST(1, attempt_count))),
                                updated_at = now()
                            WHERE id = %s::uuid
                            """,
                            (jid,),
                        )
            except Exception as update_exc:
                logger.warning("Could not schedule retry backoff for job %s: %s", jid, update_exc)
    return processed


def poll_sqs_once() -> int:
    """Poll AWS SQS / ElasticMQ and execute process_ingestion_job idempotently."""
    import boto3

    settings = get_settings()
    sqs = boto3.client(
        "sqs",
        endpoint_url=settings.sqs_endpoint_url or None,
        region_name=settings.aws_region,
    )
    resp = sqs.receive_message(
        QueueUrl=settings.sqs_queue_url,
        MaxNumberOfMessages=5,
        WaitTimeSeconds=10,
    )
    messages = resp.get("Messages", [])
    processed = 0
    for msg in messages:
        if _shutdown_event.is_set():
            break
        receipt_handle = msg["ReceiptHandle"]
        try:
            body = json.loads(msg["Body"])
            job_id = str(body["job_id"])
            res = process_ingestion_job(
                job_id,
                auto_publish=bool(body.get("auto_publish", True)),
                companion_ocr_text=body.get("companion_ocr_text"),
                companion_confidence=body.get("companion_confidence"),
                companion_transcript=body.get("companion_transcript"),
            )
            logger.info("SQS job succeeded: %s", res)
            sqs.delete_message(QueueUrl=settings.sqs_queue_url, ReceiptHandle=receipt_handle)
            processed += 1
        except ResourceValidationError as exc:
            logger.warning("Permanent validation failure for SQS message %s: %s", msg.get("MessageId"), exc)
            sqs.delete_message(QueueUrl=settings.sqs_queue_url, ReceiptHandle=receipt_handle)
        except Exception as exc:
            logger.error("SQS job failed (will retry via visibility timeout / DLQ): %s", exc)
    return processed


def poll_once() -> int:
    """Dispatch one polling cycle to SQS or PostgreSQL queue backend."""
    settings = get_settings()
    if settings.queue_backend == "sqs" and settings.sqs_queue_url:
        return poll_sqs_once()
    return poll_db_once()


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    signal.signal(signal.SIGTERM, _handle_shutdown_signal)
    signal.signal(signal.SIGINT, _handle_shutdown_signal)
    logger.info("Starting Agent Pedagogique Worker (queue_backend=%s)", settings.queue_backend)
    backoff = 1.0
    try:
        while not _shutdown_event.is_set():
            try:
                count = poll_once()
                if count > 0:
                    backoff = 1.0
                else:
                    _shutdown_event.wait(timeout=min(5.0, backoff + random.uniform(0.0, 0.5)))
                    backoff = min(5.0, backoff * 1.2)
            except KeyboardInterrupt:
                logger.info("Worker shutting down cleanly.")
                break
            except Exception as exc:
                logger.exception("Worker loop error: %s", exc)
                _shutdown_event.wait(timeout=min(10.0, backoff))
                backoff = min(10.0, backoff * 1.5)
    finally:
        close_pools()


if __name__ == "__main__":
    main()
