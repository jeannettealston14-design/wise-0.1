"""Private immutable object storage abstraction (AWS S3 / MinIO / Local private store).

Binary course files are NEVER stored inside PostgreSQL.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from app.core.config import get_settings
from app.core.security import create_signed_download_token


class PrivateObjectStorage:
    def __init__(self) -> None:
        self.settings = get_settings()
        self.backend = self.settings.storage_backend
        if self.backend == "local":
            self.base_dir = Path(self.settings.local_storage_dir)
            self.base_dir.mkdir(parents=True, exist_ok=True)
        else:
            import boto3

            self.s3 = boto3.client(
                "s3",
                endpoint_url=self.settings.s3_endpoint_url or None,
                aws_access_key_id=self.settings.s3_access_key_id or None,
                aws_secret_access_key=self.settings.s3_secret_access_key or None,
                region_name=self.settings.s3_region,
            )

    def _safe_local_path(self, storage_key: str) -> Path:
        clean = storage_key.lstrip("/").replace("..", "")
        target = (self.base_dir / clean).resolve()
        if not str(target).startswith(str(self.base_dir.resolve())):
            raise ValueError("Invalid storage key path traversal")
        return target

    def put_bytes(self, storage_key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        if self.backend == "local":
            target = self._safe_local_path(storage_key)
            if target.exists():
                raise FileExistsError(f"Immutable object already exists: {storage_key}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            return storage_key

        self.s3.put_object(
            Bucket=self.settings.s3_bucket_name,
            Key=storage_key,
            Body=data,
            ContentType=content_type,
        )
        return storage_key

    def get_bytes(self, storage_key: str) -> bytes:
        if self.backend == "local":
            target = self._safe_local_path(storage_key)
            return target.read_bytes()
        resp = self.s3.get_object(Bucket=self.settings.s3_bucket_name, Key=storage_key)
        return resp["Body"].read()

    def exists(self, storage_key: str) -> bool:
        if self.backend == "local":
            return self._safe_local_path(storage_key).exists()
        try:
            self.s3.head_object(Bucket=self.settings.s3_bucket_name, Key=storage_key)
            return True
        except Exception:
            return False

    def presigned_download_url(self, storage_key: str, user_id: str, ttl_seconds: Optional[int] = None) -> str:
        ttl = ttl_seconds or self.settings.presigned_url_ttl_seconds
        if self.backend == "local":
            token = create_signed_download_token(storage_key=storage_key, user_id=user_id, ttl_seconds=ttl)
            return f"/api/v1/resources/download?token={token}"
        return self.s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.settings.s3_bucket_name, "Key": storage_key},
            ExpiresIn=ttl,
        )


_storage_instance: Optional[PrivateObjectStorage] = None


def get_storage() -> PrivateObjectStorage:
    global _storage_instance
    if _storage_instance is None:
        _storage_instance = PrivateObjectStorage()
    return _storage_instance
