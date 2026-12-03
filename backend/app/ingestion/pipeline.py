"""Asynchronous, idempotent document & image ingestion pipeline (CDC §6.1–6.3, §11.5).

Pipeline stages:
1. Quarantine & MIME/size/antivirus check (performed at upload & re-verified by worker).
2. Immutable resource_version storage in private object storage (S3/MinIO/local).
3. Extraction via Document Analyst (PDF/DOCX/PPTX/TXT/MD) or Vision & OCR Engine (PNG/JPEG/WebP).
4. Persist resource_pages + source_blocks with extraction_confidence, confidence_method, review_required.
5. Chunking with exact SourceBlock offsets -> resource_chunks + resource_chunk_blocks (`source_mapping_status='mapped'`).
6. Embedding generation (1536d, isolated `embedding_space_id`).
7. Update resource_version status -> `indexed`, warnings, avg confidence; publish when authorized.
8. Retry with exponential backoff; move to DLQ (`dead_lettered_at`) once `attempt_count >= max_attempts`.
"""

from __future__ import annotations

import json
import uuid
from typing import Optional

from app.audio_video.processor import ExtractedMediaDocument, extract_audio_resource, extract_video_resource
from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.observability import correlation_id_var
from app.core.storage import get_storage
from app.document_analyst.extractor import (
    ExtractedDocument,
    ResourceValidationError,
    extract_document,
    quarantine_scan,
)
from app.retrieval.chunker import BlockInput, build_chunks_with_block_mappings
from app.retrieval.embeddings import embed_texts, format_pgvector
from app.vision_ocr.ocr_engine import extract_image_with_ocr

MAX_CHUNKS_PER_DOC = 2500
EMBED_BATCH_SIZE = 100


def process_ingestion_job(
    job_id: str,
    *,
    auto_publish: bool = True,
    companion_ocr_text: Optional[str] = None,
    companion_confidence: Optional[float] = None,
    companion_transcript: Optional[list[dict]] = None,
) -> dict:
    """Execute one idempotent ingestion job under the `app_worker` role."""
    settings = get_settings()
    storage = get_storage()
    cid = correlation_id_var.get() or str(uuid.uuid4())

    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT pj.id, pj.resource_id, pj.resource_version_id, pj.status,
                       pj.attempt_count, pj.max_attempts, pj.idempotency_key,
                       rv.storage_key, rv.original_filename, rv.mime_type, rv.published_at,
                       lr.owner_user_id, lr.resource_type
                FROM processing_jobs pj
                JOIN resource_versions rv ON rv.id = pj.resource_version_id
                JOIN learning_resources lr ON lr.id = pj.resource_id
                WHERE pj.id = %s::uuid
                FOR UPDATE
                """,
                (job_id,),
            )
            job = cur.fetchone()
            if not job:
                raise LookupError(f"Job introuvable : {job_id}")

            # Idempotency guard: already succeeded -> return cleanly without duplicating pages/chunks
            if job["status"] == "succeeded":
                return {
                    "job_id": str(job["id"]),
                    "status": "succeeded",
                    "idempotent_skip": True,
                    "resource_version_id": str(job["resource_version_id"]),
                }

            attempt = int(job["attempt_count"]) + 1
            cur.execute(
                """
                UPDATE processing_jobs
                SET status = 'running', attempt_count = %s, started_at = COALESCE(started_at, now()),
                    progress_pct = 15, updated_at = now(), correlation_id = COALESCE(correlation_id, %s::uuid)
                WHERE id = %s::uuid
                """,
                (attempt, cid, job_id),
            )
            cur.execute(
                "UPDATE resource_versions SET processing_status = 'processing' WHERE id = %s::uuid",
                (job["resource_version_id"],),
            )
            cur.execute(
                "UPDATE learning_resources SET processing_status = 'processing', updated_at = now() WHERE id = %s::uuid",
                (job["resource_id"],),
            )

    resource_id = str(job["resource_id"])
    version_id = str(job["resource_version_id"])
    owner_user_id = str(job["owner_user_id"])
    storage_key = str(job["storage_key"])
    original_filename = str(job["original_filename"])

    try:
        raw_bytes = storage.get_bytes(storage_key)
        res_type, real_mime = quarantine_scan(original_filename, raw_bytes)

        extracted: ExtractedDocument
        media_bundle: Optional[ExtractedMediaDocument] = None
        if res_type == "image":
            extracted = extract_image_with_ocr(
                original_filename,
                raw_bytes,
                real_mime,
                companion_ocr_text=companion_ocr_text,
                companion_confidence=companion_confidence,
            )
        elif res_type == "audio":
            media_bundle = extract_audio_resource(
                original_filename,
                raw_bytes,
                real_mime,
                companion_transcript=companion_transcript,
            )
            extracted = media_bundle.document
        elif res_type == "video":
            media_bundle = extract_video_resource(
                original_filename,
                raw_bytes,
                real_mime,
                keyframe_prefix=f"resources/{owner_user_id}/{resource_id}/keyframes/{version_id}",
                companion_transcript=companion_transcript,
            )
            extracted = media_bundle.document
            for kf_key, kf_bytes in media_bundle.keyframe_bytes.items():
                if not storage.exists(kf_key):
                    storage.put_bytes(kf_key, kf_bytes, content_type="image/jpeg")
        else:
            extracted = extract_document(original_filename, raw_bytes, res_type, real_mime)

        with db_transaction(role="app_worker") as conn:
            with conn.cursor() as cur:
                # Idempotent cleanup for retries of an unpublished version
                cur.execute("DELETE FROM resource_chunk_blocks WHERE resource_version_id = %s::uuid", (version_id,))
                cur.execute("DELETE FROM resource_chunks WHERE resource_version_id = %s::uuid", (version_id,))
                cur.execute("DELETE FROM transcript_segments WHERE resource_version_id = %s::uuid", (version_id,))
                cur.execute("DELETE FROM source_blocks WHERE resource_version_id = %s::uuid", (version_id,))
                cur.execute("DELETE FROM resource_pages WHERE resource_version_id = %s::uuid", (version_id,))

                # 1. Persist resource_pages (with frame_number & start_ms/end_ms for audio/video)
                page_id_by_num: dict[int, str] = {}
                for page in extracted.pages:
                    meta = page.metadata or {}
                    cur.execute(
                        """
                        INSERT INTO resource_pages (
                            resource_id, resource_version_id, page_number,
                            frame_number, start_ms, end_ms,
                            extracted_text, visual_summary, metadata
                        )
                        VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s, %s::jsonb)
                        RETURNING id
                        """,
                        (
                            resource_id,
                            version_id,
                            page.page_number,
                            meta.get("frame_number"),
                            meta.get("start_ms"),
                            meta.get("end_ms"),
                            page.extracted_text,
                            page.visual_summary,
                            json.dumps(meta, ensure_ascii=False),
                        ),
                    )
                    page_id_by_num[page.page_number] = str(cur.fetchone()["id"])

                # 1b. Persist audio/video diarized transcript_segments (F-022 & F-024)
                if media_bundle and media_bundle.transcript_segments:
                    for seg in media_bundle.transcript_segments:
                        cur.execute(
                            """
                            INSERT INTO transcript_segments (
                                resource_version_id, resource_page_id, segment_index,
                                start_ms, end_ms, speaker_label, speaker_index,
                                transcript_text, transcription_confidence, diarization_confidence,
                                language_code
                            )
                            VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """,
                            (
                                version_id,
                                page_id_by_num.get(seg.segment_index + 1) or page_id_by_num.get(1),
                                seg.segment_index,
                                seg.start_ms,
                                seg.end_ms,
                                seg.speaker_label,
                                seg.speaker_index,
                                seg.transcript_text,
                                seg.transcription_confidence,
                                seg.diarization_confidence,
                                seg.language_code,
                            ),
                        )
                    if media_bundle.duration_ms > 0:
                        cur.execute(
                            "UPDATE learning_resources SET duration_ms = %s WHERE id = %s::uuid",
                            (media_bundle.duration_ms, resource_id),
                        )

                # 2. Persist canonical source_blocks
                block_inputs: list[BlockInput] = []
                for blk in extracted.blocks:
                    pid = page_id_by_num.get(blk.page_number)
                    cur.execute(
                        """
                        INSERT INTO source_blocks (
                            resource_version_id, resource_page_id, block_type, ordinal,
                            locator, text_content, normalized_text,
                            extraction_confidence, confidence_method, review_required,
                            extractor_name, extractor_version
                        )
                        VALUES (
                            %s::uuid, %s::uuid, %s, %s,
                            %s::jsonb, %s, %s,
                            %s, %s, %s,
                            %s, %s
                        )
                        RETURNING id
                        """,
                        (
                            version_id,
                            pid,
                            blk.block_type,
                            blk.ordinal,
                            json.dumps(blk.locator, ensure_ascii=False),
                            blk.text_content,
                            blk.normalized_text,
                            blk.extraction_confidence,
                            blk.confidence_method,
                            blk.review_required,
                            blk.extractor_name,
                            blk.extractor_version,
                        ),
                    )
                    sb_id = str(cur.fetchone()["id"])
                    block_inputs.append(
                        BlockInput(
                            source_block_id=sb_id,
                            resource_page_id=pid,
                            page_number=blk.page_number,
                            text_content=blk.text_content,
                            extraction_confidence=blk.extraction_confidence,
                            review_required=blk.review_required,
                        )
                    )

                cur.execute(
                    "UPDATE processing_jobs SET progress_pct = 55, updated_at = now() WHERE id = %s::uuid",
                    (job_id,),
                )

                # 3. Build chunks + exact SourceBlock mappings (bounded by MAX_CHUNKS_PER_DOC)
                chunk_specs = build_chunks_with_block_mappings(block_inputs)
                if len(chunk_specs) > MAX_CHUNKS_PER_DOC:
                    raise ResourceValidationError(
                        f"Document trop volumineux : {len(chunk_specs)} segments dépassent le plafond ({MAX_CHUNKS_PER_DOC})."
                    )

        # 3b. Compute 1536d embeddings OUTSIDE any DB transaction in batches of 100
        all_vectors: list[list[float]] = []
        emb_tokens = 0
        emb_model = settings.openai_embedding_model
        emb_space_id = settings.embedding_space_id
        emb_dimensions = settings.embedding_dimensions
        emb_is_simulated = True
        if chunk_specs:
            for start in range(0, len(chunk_specs), EMBED_BATCH_SIZE):
                batch_texts = [c.chunk_text for c in chunk_specs[start : start + EMBED_BATCH_SIZE]]
                batch_res = embed_texts(batch_texts)
                all_vectors.extend(batch_res.vectors)
                emb_tokens += int(batch_res.input_tokens)
                emb_model = batch_res.model_name
                emb_space_id = batch_res.space_id
                emb_dimensions = batch_res.dimensions
                emb_is_simulated = batch_res.is_simulated

        if emb_is_simulated or emb_model.startswith("mock"):
            emb_provider = "mock-embedding"
            emb_cost = 0.0
        elif "gemini" in emb_model.lower():
            emb_provider = "gemini"
            emb_cost = round(emb_tokens * 0.015 / 1_000_000, 7)
        else:
            emb_provider = "openai"
            emb_cost = round(emb_tokens * 0.02 / 1_000_000, 7)

        # 4. Tx 3: persist chunks, finalize resource_version/job & log usage_ledger
        with db_transaction(role="app_worker") as conn:
            with conn.cursor() as cur:
                if chunk_specs:
                    for c_spec, vec in zip(chunk_specs, all_vectors):
                        cur.execute(
                            """
                            INSERT INTO resource_chunks (
                                resource_id, resource_version_id, page_id, chunk_index,
                                chunk_text, token_count, language_code,
                                embedding_model, embedding_space_id, embedding_dimensions,
                                embedding, source_mapping_status, metadata
                            )
                            VALUES (
                                %s::uuid, %s::uuid, %s::uuid, %s,
                                %s, %s, %s,
                                %s, %s, %s,
                                %s::vector, 'mapped', %s::jsonb
                            )
                            RETURNING id
                            """,
                            (
                                resource_id,
                                version_id,
                                c_spec.resource_page_id,
                                c_spec.chunk_index,
                                c_spec.chunk_text,
                                c_spec.token_count,
                                extracted.language_code,
                                emb_model,
                                emb_space_id,
                                emb_dimensions,
                                format_pgvector(vec),
                                json.dumps(c_spec.metadata, ensure_ascii=False),
                            ),
                        )
                        chunk_id = str(cur.fetchone()["id"])
                        for m in c_spec.mappings:
                            cur.execute(
                                """
                                INSERT INTO resource_chunk_blocks (
                                    chunk_id, source_block_id, resource_version_id,
                                    sequence_no, char_start, char_end
                                )
                                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, %s)
                                ON CONFLICT (chunk_id, source_block_id) DO NOTHING
                                """,
                                (chunk_id, m.source_block_id, version_id, m.sequence_no, m.char_start, m.char_end),
                            )

                if job["published_at"] is None:
                    cur.execute(
                        """
                        UPDATE resource_versions
                        SET language_code = %s,
                            processing_status = 'indexed',
                            extractor_name = %s,
                            extractor_version = %s,
                            extraction_confidence_avg = %s,
                            extraction_warnings = %s::jsonb,
                            published_at = CASE WHEN %s THEN now() ELSE NULL END
                        WHERE id = %s::uuid
                        """,
                        (
                            extracted.language_code,
                            extracted.extractor_name,
                            extracted.extractor_version,
                            extracted.extraction_confidence_avg,
                            json.dumps(extracted.warnings, ensure_ascii=False),
                            auto_publish,
                            version_id,
                        ),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE resource_versions
                        SET processing_status = 'indexed',
                            extraction_confidence_avg = %s,
                            extraction_warnings = %s::jsonb
                        WHERE id = %s::uuid
                        """,
                        (
                            extracted.extraction_confidence_avg,
                            json.dumps(extracted.warnings, ensure_ascii=False),
                            version_id,
                        ),
                    )

                if auto_publish:
                    cur.execute(
                        """
                        UPDATE learning_resources
                        SET current_version_id = %s::uuid,
                            processing_status = 'indexed',
                            language_code = %s,
                            processing_error = NULL,
                            updated_at = now()
                        WHERE id = %s::uuid
                        """,
                        (version_id, extracted.language_code, resource_id),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE learning_resources
                        SET processing_status = 'indexed',
                            processing_error = NULL,
                            updated_at = now()
                        WHERE id = %s::uuid
                        """,
                        (resource_id,),
                    )

                cur.execute(
                    """
                    UPDATE processing_jobs
                    SET status = 'succeeded', progress_pct = 100, error_message = NULL,
                        finished_at = now(), updated_at = now()
                    WHERE id = %s::uuid
                    """,
                    (job_id,),
                )

                # Log ingestion usage in usage_ledger (F-020)
                cur.execute(
                    """
                    INSERT INTO usage_ledger (
                        user_id, operation, provider, model_name,
                        input_tokens, output_tokens, duration_ms,
                        estimated_cost_usd, correlation_id
                    )
                    VALUES (%s::uuid, 'ingestion_embed', %s, %s, %s, 0, 0, %s, %s::uuid)
                    """,
                    (
                        owner_user_id,
                        emb_provider,
                        emb_model,
                        emb_tokens,
                        emb_cost,
                        cid,
                    ),
                )

        return {
            "job_id": job_id,
            "status": "succeeded",
            "resource_id": resource_id,
            "resource_version_id": version_id,
            "pages_count": len(extracted.pages),
            "blocks_count": len(block_inputs),
            "chunks_count": len(chunk_specs),
            "warnings": extracted.warnings,
            "extraction_confidence_avg": extracted.extraction_confidence_avg,
        }

    except Exception as exc:
        permanent = isinstance(exc, ResourceValidationError)
        with db_transaction(role="app_worker") as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT attempt_count, max_attempts FROM processing_jobs WHERE id = %s::uuid",
                    (job_id,),
                )
                row = cur.fetchone()
                exhausted = permanent or (row and int(row["attempt_count"]) >= int(row["max_attempts"]))
                cur.execute(
                    """
                    UPDATE processing_jobs
                    SET status = 'failed',
                        error_message = %s,
                        dead_lettered_at = CASE WHEN %s THEN now() ELSE dead_lettered_at END,
                        finished_at = now(),
                        updated_at = now()
                    WHERE id = %s::uuid
                    """,
                    (str(exc)[:1000], exhausted, job_id),
                )
                cur.execute(
                    "UPDATE resource_versions SET processing_status = 'failed' WHERE id = %s::uuid",
                    (version_id,),
                )
                cur.execute(
                    """
                    UPDATE learning_resources
                    SET processing_status = 'failed', processing_error = %s, updated_at = now()
                    WHERE id = %s::uuid
                    """,
                    (str(exc)[:1000], resource_id),
                )
        raise
