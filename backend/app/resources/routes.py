"""Resources, immutable versioning, extraction reports, SourceBlock viewer, and async job status (F-004..F-007, F-019)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import tempfile
import urllib.parse
import uuid
from typing import Any, Iterator, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse

from app.core.antivirus import AntivirusUnavailableError
from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.observability import correlation_id_var
from app.core.security import verify_signed_download_token
from app.core.storage import PrivateObjectStorage, get_storage
from app.document_analyst.extractor import (
    ResourceSizeExceededError,
    ResourceValidationError,
    quarantine_scan,
)
from app.identity.deps import AuthPrincipal, get_current_user, require_verified_user
from app.ingestion.pipeline import process_ingestion_job

router = APIRouter(tags=["Ressources & Versions"])

_UPLOAD_CHUNK_BYTES = 1024 * 1024  # 1 MiB
_SPOOLED_MAX_BYTES = 8 * 1024 * 1024  # 8 MiB RAM threshold before spilling to temp file
_SYNC_INGESTION_MAX_BYTES = 15 * 1024 * 1024  # > 15 Mo automatically queued asynchronously


def _parse_optional_uuid(value: Optional[str], field_name: str) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        return str(uuid.UUID(cleaned))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"{field_name} invalide (UUID attendu).",
        ) from exc


def _parse_required_uuid(value: str, field_name: str) -> str:
    try:
        return str(uuid.UUID((value or "").strip()))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"{field_name} invalide (UUID attendu).",
        ) from exc


def _parse_companion_transcript(raw_json: Optional[str]) -> Optional[list[dict]]:
    if not raw_json:
        return None
    try:
        parsed = json.loads(raw_json)
        if not isinstance(parsed, list) or not all(isinstance(item, dict) for item in parsed):
            raise ValueError("list[dict] expected")
        return parsed
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="companion_transcript_json invalide.",
        ) from exc


async def _read_upload_bounded(file: UploadFile) -> tuple[tempfile.SpooledTemporaryFile[bytes], int, str]:
    """Stream upload in 1 MiB chunks into a SpooledTemporaryFile with incremental SHA-256."""
    settings = get_settings()
    hard_cap = max(
        settings.max_video_bytes,
        settings.max_office_bytes,
        settings.max_pdf_bytes,
        settings.max_audio_bytes,
        settings.max_image_bytes,
    )
    max_read = hard_cap + 1
    spooled: tempfile.SpooledTemporaryFile[bytes] = tempfile.SpooledTemporaryFile(max_size=_SPOOLED_MAX_BYTES)
    hasher = hashlib.sha256()
    total = 0
    try:
        while True:
            chunk = await file.read(_UPLOAD_CHUNK_BYTES)
            if not chunk:
                break
            total += len(chunk)
            if total >= max_read:
                raise HTTPException(
                    status_code=413,
                    detail=f"Fichier trop volumineux (> {hard_cap // (1024 * 1024)} Mo).",
                )
            spooled.write(chunk)
            hasher.update(chunk)
        spooled.seek(0)
        return spooled, total, hasher.hexdigest()
    except Exception:
        spooled.close()
        raise


def _scan_spooled_upload(spooled: tempfile.SpooledTemporaryFile[bytes], filename: str) -> tuple[str, str]:
    spooled.seek(0)
    data = spooled.read()
    return quarantine_scan(filename, data)


def _put_spooled_upload(storage_key: str, spooled: tempfile.SpooledTemporaryFile[bytes], content_type: str) -> str:
    spooled.seek(0)
    data = spooled.read()
    return get_storage().put_bytes(storage_key, data, content_type=content_type)


def _best_effort_delete_object(storage_key: str) -> None:
    try:
        get_storage().delete_bytes(storage_key)
    except Exception:
        pass


def _build_content_disposition(raw_filename: str) -> str:
    """Build an RFC 5987 Content-Disposition header with sanitized filename and UTF-8 fallback."""
    cleaned = re.sub(r'[\x00-\x1f\x7f\r\n;"\\]+', "_", (raw_filename or "document").strip()) or "document"
    ascii_fallback = cleaned.encode("ascii", "ignore").decode("ascii").strip() or "document"
    utf8_encoded = urllib.parse.quote(cleaned, safe="")
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{utf8_encoded}'


def _stream_storage_chunks(storage: Any, storage_key: str, chunk_size: int = _UPLOAD_CHUNK_BYTES) -> Iterator[bytes]:
    is_unpatched_local = (
        isinstance(storage, PrivateObjectStorage)
        and getattr(storage, "backend", None) == "local"
        and "get_bytes" not in getattr(storage, "__dict__", {})
        and type(storage).get_bytes is PrivateObjectStorage.get_bytes
    )
    if is_unpatched_local:
        path = storage._safe_local_path(storage_key)
        with open(path, "rb") as fp:
            while True:
                chunk = fp.read(chunk_size)
                if not chunk:
                    break
                yield chunk
        return

    is_unpatched_s3 = (
        isinstance(storage, PrivateObjectStorage)
        and getattr(storage, "backend", None) != "local"
        and hasattr(storage, "s3")
        and "get_bytes" not in getattr(storage, "__dict__", {})
        and type(storage).get_bytes is PrivateObjectStorage.get_bytes
    )
    if is_unpatched_s3:
        resp = storage.s3.get_object(Bucket=storage.settings.s3_bucket_name, Key=storage_key)
        body = resp["Body"]
        try:
            for chunk in body.iter_chunks(chunk_size=chunk_size):
                if chunk:
                    yield chunk
        finally:
            if hasattr(body, "close"):
                body.close()
        return

    data = storage.get_bytes(storage_key)
    for offset in range(0, len(data), chunk_size):
        yield data[offset : offset + chunk_size]


def _enqueue_sqs_job(
    *,
    job_id: str,
    auto_publish: bool,
    companion_ocr_text: Optional[str],
    companion_confidence: Optional[float],
    companion_transcript: Optional[list[dict]],
) -> None:
    import boto3

    settings = get_settings()
    sqs = boto3.client(
        "sqs",
        endpoint_url=settings.sqs_endpoint_url or None,
        region_name=settings.aws_region,
    )
    payload = {
        "job_id": job_id,
        "auto_publish": auto_publish,
        "companion_ocr_text": companion_ocr_text,
        "companion_confidence": companion_confidence,
        "companion_transcript": companion_transcript,
    }
    sqs.send_message(
        QueueUrl=settings.sqs_queue_url,
        MessageBody=json.dumps(payload, ensure_ascii=False),
    )


def _dispatch_ingestion_job(
    background_tasks: BackgroundTasks,
    *,
    job_id: str,
    process_sync: bool,
    auto_publish: bool,
    companion_ocr_text: Optional[str],
    companion_confidence: Optional[float],
    companion_transcript: Optional[list[dict]],
) -> Optional[dict]:
    if process_sync:
        return process_ingestion_job(
            job_id,
            auto_publish=auto_publish,
            companion_ocr_text=companion_ocr_text,
            companion_confidence=companion_confidence,
            companion_transcript=companion_transcript,
        )
    settings = get_settings()
    if settings.queue_backend == "sqs" and settings.sqs_queue_url:
        _enqueue_sqs_job(
            job_id=job_id,
            auto_publish=auto_publish,
            companion_ocr_text=companion_ocr_text,
            companion_confidence=companion_confidence,
            companion_transcript=companion_transcript,
        )
    else:
        background_tasks.add_task(
            process_ingestion_job,
            job_id,
            auto_publish=auto_publish,
            companion_ocr_text=companion_ocr_text,
            companion_confidence=companion_confidence,
            companion_transcript=companion_transcript,
        )
    return None


@router.post("/resources/upload", status_code=status.HTTP_201_CREATED)
async def upload_resource(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    course_id: Optional[str] = Form(default=None),
    module_id: Optional[str] = Form(default=None),
    is_private: bool = Form(default=True),
    authorized_declaration: bool = Form(default=True),
    process_sync: bool = Form(default=False),
    auto_publish: bool = Form(default=True),
    companion_ocr_text: Optional[str] = Form(default=None),
    companion_confidence: Optional[float] = Form(default=None),
    companion_transcript_json: Optional[str] = Form(default=None),
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Upload a course resource, run quarantine & real-MIME check, create immutable v1, and queue ingestion (F-004)."""
    if not authorized_declaration:
        raise HTTPException(
            status_code=400,
            detail="Vous devez confirmer disposer des droits d'usage pour importer ce support (§12.4).",
        )

    parsed_course_id = _parse_optional_uuid(course_id, "course_id")
    parsed_module_id = _parse_optional_uuid(module_id, "module_id")
    companion_transcript = _parse_companion_transcript(companion_transcript_json)

    filename = file.filename or "document.txt"
    spooled, file_size, digest = await _read_upload_bounded(file)

    effective_course_id = parsed_course_id
    effective_module_id = parsed_module_id
    effective_is_private = is_private
    saved_to_personal_library = False
    res_id = str(uuid.uuid4())
    ver_id = str(uuid.uuid4())
    cid = correlation_id_var.get() or str(uuid.uuid4())
    storage_key = f"resources/{principal.user_id}/{res_id}/v1/{digest[:16]}_{uuid.uuid4().hex[:8]}"

    try:
        # Verify course membership/authorization BEFORE quarantine_scan & put_bytes
        if parsed_course_id:
            with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT c.id, c.owner_user_id,
                               app.is_course_member(c.id) AS is_member,
                               EXISTS (
                                   SELECT 1 FROM course_memberships cm
                                   WHERE cm.course_id = c.id
                                     AND cm.user_id = %s::uuid
                                     AND cm.course_role IN ('teacher', 'assistant')
                               ) AS is_course_editor
                        FROM courses c
                        WHERE c.id = %s::uuid
                        """,
                        (principal.user_id, parsed_course_id),
                    )
                    course_row = cur.fetchone()
                    if not course_row or (
                        str(course_row["owner_user_id"]) != principal.user_id and not bool(course_row["is_member"])
                    ):
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Accès refusé : vous devez être propriétaire ou membre du cours ciblé.",
                        )
                    # Preserve RLS invariant (005 learning_resources_owner_worker_write):
                    # learners enrolled in someone else's course store uploaded files in their personal private library.
                    if str(course_row["owner_user_id"]) != principal.user_id and not bool(course_row["is_course_editor"]):
                        effective_course_id = None
                        effective_module_id = None
                        effective_is_private = True
                        saved_to_personal_library = True

        try:
            res_type, real_mime = await asyncio.to_thread(_scan_spooled_upload, spooled, filename)
        except AntivirusUnavailableError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except ResourceSizeExceededError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        except ResourceValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        await asyncio.to_thread(_put_spooled_upload, storage_key, spooled, real_mime)
    finally:
        spooled.close()

    clean_title = (title or filename).strip()[:300]
    org_id = principal.active_org_id if not effective_is_private else None

    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO learning_resources (
                        id, owner_user_id, organization_id, course_id, module_id,
                        resource_type, processing_status, title, original_filename,
                        mime_type, storage_key, file_size_bytes, sha256, is_private
                    )
                    VALUES (
                        %s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid,
                        %s, 'queued', %s, %s,
                        %s, %s, %s, %s, %s
                    )
                    """,
                    (
                        res_id,
                        principal.user_id,
                        org_id,
                        effective_course_id,
                        effective_module_id,
                        res_type,
                        clean_title,
                        filename,
                        real_mime,
                        storage_key,
                        file_size,
                        digest,
                        effective_is_private,
                    ),
                )
                cur.execute(
                    """
                    INSERT INTO resource_versions (
                        id, resource_id, version_no, storage_key, original_filename,
                        mime_type, file_size_bytes, sha256, processing_status, created_by
                    )
                    VALUES (%s::uuid, %s::uuid, 1, %s, %s, %s, %s, %s, 'queued', %s::uuid)
                    """,
                    (ver_id, res_id, storage_key, filename, real_mime, file_size, digest, principal.user_id),
                )
                cur.execute(
                    "UPDATE learning_resources SET current_version_id = %s::uuid WHERE id = %s::uuid",
                    (ver_id, res_id),
                )
                idem_key = f"ingest:{ver_id}:v1"
                cur.execute(
                    """
                    INSERT INTO processing_jobs (
                        resource_id, resource_version_id, job_type, status,
                        priority, idempotency_key, correlation_id
                    )
                    VALUES (%s::uuid, %s::uuid, 'full_pipeline', 'queued', 5, %s, %s::uuid)
                    RETURNING id
                    """,
                    (res_id, ver_id, idem_key, cid),
                )
                job_id = str(cur.fetchone()["id"])
    except Exception:
        await asyncio.to_thread(_best_effort_delete_object, storage_key)
        raise

    effective_process_sync = bool(process_sync and file_size <= _SYNC_INGESTION_MAX_BYTES)
    async_fallback = bool(process_sync and not effective_process_sync)

    ingestion_result = _dispatch_ingestion_job(
        background_tasks,
        job_id=job_id,
        process_sync=effective_process_sync,
        auto_publish=auto_publish,
        companion_ocr_text=companion_ocr_text,
        companion_confidence=companion_confidence,
        companion_transcript=companion_transcript,
    )

    return {
        "resource_id": res_id,
        "version_id": ver_id,
        "version_no": 1,
        "job_id": job_id,
        "resource_type": res_type,
        "mime_type": real_mime,
        "sha256": digest,
        "status": ingestion_result["status"] if ingestion_result else "queued",
        "async_fallback": async_fallback,
        "saved_to_personal_library": saved_to_personal_library,
        "ingestion": ingestion_result,
    }


@router.post("/resources/{resource_id}/versions", status_code=status.HTTP_201_CREATED)
async def upload_new_resource_version(
    resource_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    process_sync: bool = Form(default=False),
    auto_publish: bool = Form(default=True),
    companion_ocr_text: Optional[str] = Form(default=None),
    companion_confidence: Optional[float] = Form(default=None),
    companion_transcript_json: Optional[str] = Form(default=None),
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Create a NEW immutable resource_version (F-005); historical versions & citations remain intact."""
    parsed_resource_id = _parse_required_uuid(resource_id, "resource_id")
    companion_transcript = _parse_companion_transcript(companion_transcript_json)

    filename = file.filename or "document.txt"
    spooled, file_size, digest = await _read_upload_bounded(file)
    ver_id = str(uuid.uuid4())
    cid = correlation_id_var.get() or str(uuid.uuid4())

    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, owner_user_id FROM learning_resources WHERE id = %s::uuid",
                    (parsed_resource_id,),
                )
                res = cur.fetchone()
                if not res or str(res["owner_user_id"]) != principal.user_id:
                    raise HTTPException(status_code=403, detail="Seul le propriétaire peut créer une nouvelle version.")
                cur.execute(
                    "SELECT COALESCE(MAX(version_no), 0) + 1 AS next_v FROM resource_versions WHERE resource_id = %s::uuid",
                    (parsed_resource_id,),
                )
                next_v = int(cur.fetchone()["next_v"])

        try:
            res_type, real_mime = await asyncio.to_thread(_scan_spooled_upload, spooled, filename)
        except AntivirusUnavailableError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except ResourceSizeExceededError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        except ResourceValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        storage_key = f"resources/{principal.user_id}/{parsed_resource_id}/v{next_v}/{digest[:16]}_{uuid.uuid4().hex[:8]}"
        await asyncio.to_thread(_put_spooled_upload, storage_key, spooled, real_mime)
    finally:
        spooled.close()

    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, owner_user_id FROM learning_resources WHERE id = %s::uuid",
                    (parsed_resource_id,),
                )
                res = cur.fetchone()
                if not res or str(res["owner_user_id"]) != principal.user_id:
                    raise HTTPException(status_code=403, detail="Seul le propriétaire peut créer une nouvelle version.")

                cur.execute(
                    """
                    INSERT INTO resource_versions (
                        id, resource_id, version_no, storage_key, original_filename,
                        mime_type, file_size_bytes, sha256, processing_status, created_by
                    )
                    VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s, 'queued', %s::uuid)
                    """,
                    (ver_id, parsed_resource_id, next_v, storage_key, filename, real_mime, file_size, digest, principal.user_id),
                )
                idem_key = f"ingest:{ver_id}:v{next_v}"
                cur.execute(
                    """
                    INSERT INTO processing_jobs (
                        resource_id, resource_version_id, job_type, status,
                        priority, idempotency_key, correlation_id
                    )
                    VALUES (%s::uuid, %s::uuid, 'full_pipeline', 'queued', 5, %s, %s::uuid)
                    RETURNING id
                    """,
                    (parsed_resource_id, ver_id, idem_key, cid),
                )
                job_id = str(cur.fetchone()["id"])
    except Exception:
        await asyncio.to_thread(_best_effort_delete_object, storage_key)
        raise

    effective_process_sync = bool(process_sync and file_size <= _SYNC_INGESTION_MAX_BYTES)
    async_fallback = bool(process_sync and not effective_process_sync)

    ingestion_result = _dispatch_ingestion_job(
        background_tasks,
        job_id=job_id,
        process_sync=effective_process_sync,
        auto_publish=auto_publish,
        companion_ocr_text=companion_ocr_text,
        companion_confidence=companion_confidence,
        companion_transcript=companion_transcript,
    )

    return {
        "resource_id": parsed_resource_id,
        "version_id": ver_id,
        "version_no": next_v,
        "job_id": job_id,
        "sha256": digest,
        "status": ingestion_result["status"] if ingestion_result else "queued",
        "async_fallback": async_fallback,
        "ingestion": ingestion_result,
    }


@router.get("/resources")
def list_resources(
    course_id: Optional[str] = Query(default=None),
    principal: AuthPrincipal = Depends(get_current_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            if course_id:
                cur.execute(
                    """
                    SELECT lr.id, lr.owner_user_id, lr.course_id, lr.resource_type, lr.processing_status,
                           lr.title, lr.original_filename, lr.mime_type, lr.file_size_bytes,
                           lr.is_private, lr.current_version_id, lr.created_at,
                           rv.version_no, rv.extraction_confidence_avg, rv.extraction_warnings, rv.published_at
                    FROM learning_resources lr
                    LEFT JOIN resource_versions rv ON rv.id = lr.current_version_id
                    WHERE lr.course_id = %s::uuid
                    ORDER BY lr.created_at DESC
                    """,
                    (course_id,),
                )
            else:
                cur.execute(
                    """
                    SELECT lr.id, lr.owner_user_id, lr.course_id, lr.resource_type, lr.processing_status,
                           lr.title, lr.original_filename, lr.mime_type, lr.file_size_bytes,
                           lr.is_private, lr.current_version_id, lr.created_at,
                           rv.version_no, rv.extraction_confidence_avg, rv.extraction_warnings, rv.published_at
                    FROM learning_resources lr
                    LEFT JOIN resource_versions rv ON rv.id = lr.current_version_id
                    ORDER BY lr.created_at DESC
                    """
                )
            rows = cur.fetchall()
    return {
        "resources": [
            {
                **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()},
                "extraction_confidence_avg": (
                    float(r["extraction_confidence_avg"]) if r["extraction_confidence_avg"] is not None else None
                ),
            }
            for r in rows
        ]
    }


@router.get("/resources/download")
def download_presigned_resource(token: str = Query(...)):
    """Serve private object via short-TTL signed URL (never public bucket)."""
    try:
        payload = verify_signed_download_token(token)
    except Exception as exc:
        raise HTTPException(status_code=403, detail="Lien de téléchargement expiré ou invalide.") from exc
    storage = get_storage()
    storage_key = payload["storage_key"]
    filename = storage_key.rsplit("/", 1)[-1] or "resource.bin"
    return StreamingResponse(
        _stream_storage_chunks(storage, storage_key),
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": _build_content_disposition(filename),
        },
    )


@router.get("/resources/{resource_id}")
def get_resource(resource_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    parsed_resource_id = _parse_required_uuid(resource_id, "resource_id")
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, owner_user_id, organization_id, course_id, resource_type, processing_status,
                       title, original_filename, mime_type, file_size_bytes, is_private,
                       current_version_id, processing_error, created_at, updated_at
                FROM learning_resources WHERE id = %s::uuid
                """,
                (parsed_resource_id,),
            )
            res = cur.fetchone()
            if not res:
                raise HTTPException(status_code=404, detail="Ressource introuvable ou accès refusé.")

            cur.execute(
                """
                SELECT id, version_no, storage_key, original_filename, mime_type, file_size_bytes,
                       sha256, language_code, processing_status, extractor_name, extractor_version,
                       extraction_confidence_avg, extraction_warnings, published_at, created_at
                FROM resource_versions
                WHERE resource_id = %s::uuid
                ORDER BY version_no DESC
                """,
                (parsed_resource_id,),
            )
            versions = cur.fetchall()

    storage = get_storage()
    formatted_versions = []
    for v in versions:
        d = {k: (str(val) if k == "id" else val) for k, val in dict(v).items() if k != "storage_key"}
        d["extraction_confidence_avg"] = (
            float(v["extraction_confidence_avg"]) if v["extraction_confidence_avg"] is not None else None
        )
        d["download_url"] = storage.presigned_download_url(v["storage_key"], principal.user_id)
        formatted_versions.append(d)

    return {
        "resource": {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(res).items()},
        "versions": formatted_versions,
    }


@router.post("/resources/{resource_id}/versions/{version_id}/publish")
def publish_resource_version(
    resource_id: str,
    version_id: str,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT owner_user_id FROM learning_resources WHERE id = %s::uuid",
                (resource_id,),
            )
            lr = cur.fetchone()
            if not lr or str(lr["owner_user_id"]) != principal.user_id:
                raise HTTPException(status_code=403, detail="Seul le propriétaire peut publier une version.")

            cur.execute(
                """
                UPDATE resource_versions
                SET published_at = COALESCE(published_at, now())
                WHERE id = %s::uuid AND resource_id = %s::uuid
                RETURNING id, version_no, published_at
                """,
                (version_id, resource_id),
            )
            ver = cur.fetchone()
            if not ver:
                raise HTTPException(status_code=404, detail="Version introuvable.")

            cur.execute(
                "UPDATE learning_resources SET current_version_id = %s::uuid, updated_at = now() WHERE id = %s::uuid",
                (version_id, resource_id),
            )
    return {"resource_id": resource_id, "version_id": str(ver["id"]), "version_no": int(ver["version_no"]), "published_at": ver["published_at"]}


@router.get("/resources/{resource_id}/versions/{version_id}/blocks")
def list_version_source_blocks(
    resource_id: str,
    version_id: str,
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Return canonical SourceBlocks + page info + extraction confidence + chunk mappings (F-006, F-007)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT sb.id, sb.resource_version_id, sb.resource_page_id, rp.page_number,
                       sb.block_type, sb.ordinal, sb.locator, sb.text_content,
                       sb.extraction_confidence, sb.confidence_method, sb.review_required,
                       sb.extractor_name, sb.extractor_version,
                       COALESCE(
                           (SELECT json_agg(json_build_object('chunk_id', rcb.chunk_id, 'char_start', rcb.char_start, 'char_end', rcb.char_end))
                            FROM resource_chunk_blocks rcb WHERE rcb.source_block_id = sb.id),
                           '[]'::json
                       ) AS chunk_mappings
                FROM source_blocks sb
                LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
                JOIN resource_versions rv ON rv.id = sb.resource_version_id
                WHERE sb.resource_version_id = %s::uuid AND rv.resource_id = %s::uuid
                ORDER BY sb.ordinal ASC
                """,
                (version_id, resource_id),
            )
            rows = cur.fetchall()
    return {
        "resource_id": resource_id,
        "version_id": version_id,
        "blocks": [
            {
                **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()},
                "extraction_confidence": (
                    float(r["extraction_confidence"]) if r["extraction_confidence"] is not None else None
                ),
            }
            for r in rows
        ],
    }


@router.get("/resources/{resource_id}/versions/{version_id}/report")
def get_extraction_report(
    resource_id: str,
    version_id: str,
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Per-page extraction quality report (F-006): empty pages, low-confidence blocks, warnings."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, version_no, processing_status, extractor_name, extractor_version,
                       extraction_confidence_avg, extraction_warnings, published_at
                FROM resource_versions
                WHERE id = %s::uuid AND resource_id = %s::uuid
                """,
                (version_id, resource_id),
            )
            ver = cur.fetchone()
            if not ver:
                raise HTTPException(status_code=404, detail="Version introuvable ou accès refusé.")

            cur.execute(
                """
                SELECT rp.page_number,
                       LENGTH(COALESCE(rp.extracted_text, '')) AS char_count,
                       COUNT(sb.id) AS block_count,
                       COUNT(sb.id) FILTER (WHERE sb.review_required = true) AS review_blocks,
                       COUNT(sb.id) FILTER (WHERE sb.extraction_confidence IS NULL OR sb.extraction_confidence < 0.70) AS uncertain_blocks,
                       ROUND(AVG(sb.extraction_confidence), 4) AS avg_page_confidence
                FROM resource_pages rp
                LEFT JOIN source_blocks sb ON sb.resource_page_id = rp.id
                WHERE rp.resource_version_id = %s::uuid
                GROUP BY rp.page_number, rp.extracted_text
                ORDER BY rp.page_number ASC
                """,
                (version_id,),
            )
            pages = cur.fetchall()

    return {
        "resource_id": resource_id,
        "version_id": str(ver["id"]),
        "version_no": int(ver["version_no"]),
        "processing_status": ver["processing_status"],
        "extractor": f"{ver['extractor_name']}@{ver['extractor_version']}",
        "extraction_confidence_avg": (
            float(ver["extraction_confidence_avg"]) if ver["extraction_confidence_avg"] is not None else None
        ),
        "warnings": ver["extraction_warnings"] or [],
        "pages": [
            {
                "page_number": int(p["page_number"]) if p["page_number"] is not None else None,
                "char_count": int(p["char_count"] or 0),
                "is_empty": int(p["char_count"] or 0) == 0,
                "block_count": int(p["block_count"] or 0),
                "review_blocks": int(p["review_blocks"] or 0),
                "uncertain_blocks": int(p["uncertain_blocks"] or 0),
                "avg_page_confidence": float(p["avg_page_confidence"]) if p["avg_page_confidence"] is not None else None,
            }
            for p in pages
        ],
    }


@router.get("/resources/{resource_id}/versions/{version_id}/transcript")
def list_version_transcript_segments(
    resource_id: str,
    version_id: str,
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Return timestamped & diarized audio/video transcript segments (F-022 & F-024)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT ts.id, ts.segment_index, ts.start_ms, ts.end_ms, ts.speaker_label,
                       ts.speaker_index, ts.transcript_text, ts.transcription_confidence,
                       ts.diarization_confidence, ts.language_code
                FROM transcript_segments ts
                JOIN resource_versions rv ON rv.id = ts.resource_version_id
                WHERE ts.resource_version_id = %s::uuid AND rv.resource_id = %s::uuid
                ORDER BY ts.segment_index ASC
                """,
                (version_id, resource_id),
            )
            rows = cur.fetchall()
    return {
        "resource_id": resource_id,
        "version_id": version_id,
        "segments": [
            {
                **{k: (str(v) if k == "id" else v) for k, v in dict(r).items()},
                "transcription_confidence": (
                    float(r["transcription_confidence"]) if r["transcription_confidence"] is not None else None
                ),
                "diarization_confidence": (
                    float(r["diarization_confidence"]) if r["diarization_confidence"] is not None else None
                ),
            }
            for r in rows
        ],
    }


@router.get("/resources/{resource_id}/download")
def download_authenticated_resource(
    resource_id: str,
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Download the active version binary of an accessible resource with RLS enforcement."""
    parsed_resource_id = _parse_required_uuid(resource_id, "resource_id")
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lr.storage_key AS fallback_key, lr.original_filename AS fallback_name,
                       lr.mime_type AS fallback_mime,
                       rv.storage_key, rv.original_filename, rv.mime_type
                FROM learning_resources lr
                LEFT JOIN resource_versions rv ON rv.id = lr.current_version_id
                WHERE lr.id = %s::uuid
                """,
                (parsed_resource_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Ressource introuvable ou accès refusé.")

    storage_key = str(row["storage_key"] or row["fallback_key"])
    filename = str(row["original_filename"] or row["fallback_name"] or "document")
    mime_type = str(row["mime_type"] or row["fallback_mime"] or "application/octet-stream")
    storage = get_storage()
    return StreamingResponse(
        _stream_storage_chunks(storage, storage_key),
        media_type=mime_type,
        headers={
            "Content-Disposition": _build_content_disposition(filename),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/jobs/{job_id}")
def get_job_status(job_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    """Resumable async ingestion job status (F-019)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, resource_id, resource_version_id, job_type, status,
                       progress_pct, attempt_count, max_attempts, error_message,
                       correlation_id, queued_at, started_at, finished_at, dead_lettered_at
                FROM processing_jobs WHERE id = %s::uuid
                """,
                (job_id,),
            )
            job = cur.fetchone()
            if not job:
                raise HTTPException(status_code=404, detail="Tâche introuvable ou accès refusé.")
    return {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(job).items()}
