from functools import lru_cache
import os
from pathlib import Path
from typing import List

try:
    from pydantic import Field
    from pydantic_settings import BaseSettings, SettingsConfigDict
    _HAS_PYDANTIC_SETTINGS = True
except ImportError:
    BaseSettings = object  # type: ignore[assignment,misc]
    SettingsConfigDict = None  # type: ignore[assignment]

    def Field(default=None, **_kwargs):  # type: ignore[no-redef]
        return default

    _HAS_PYDANTIC_SETTINGS = False


class Settings(BaseSettings):  # type: ignore[misc]
    if _HAS_PYDANTIC_SETTINGS:
        model_config = SettingsConfigDict(
            env_file=(str(Path(__file__).resolve().parents[3] / ".env"), ".env"),
            env_file_encoding="utf-8",
            extra="ignore",
            populate_by_name=True,
        )

    def __init__(self, **kwargs):
        if _HAS_PYDANTIC_SETTINGS:
            super().__init__(**kwargs)
        else:
            for attr, val in self.__class__.__dict__.items():
                if not attr.startswith("_") and not callable(val) and not isinstance(val, property):
                    env_val = os.getenv(attr.upper())
                    if attr in kwargs:
                        setattr(self, attr, kwargs[attr])
                    elif env_val is not None:
                        if isinstance(val, bool):
                            setattr(self, attr, env_val.lower() in ("1", "true", "yes"))
                        elif isinstance(val, int):
                            setattr(self, attr, int(env_val))
                        elif isinstance(val, float):
                            setattr(self, attr, float(env_val))
                        else:
                            setattr(self, attr, env_val)
                    else:
                        setattr(self, attr, val)

    # Application
    app_env: str = "development"
    app_name: str = "Agent Pedagogique Multimodal v2.0"
    app_version: str = "2.5.1"
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Database (PostgreSQL 16+ / PgBouncer / PGlite local dev)
    database_url: str = "postgresql://app_runtime:change_me_runtime@127.0.0.1:5432/postgres"
    database_worker_url: str = "postgresql://app_worker:change_me_worker@127.0.0.1:5432/postgres"
    database_admin_url: str = "postgresql://app_admin:change_me_admin@127.0.0.1:5432/postgres"
    database_migrator_url: str = "postgresql://postgres:postgres@127.0.0.1:5432/postgres"
    db_use_set_local_role: bool = False  # True for single-user PGlite socket; enforces SET LOCAL ROLE

    # Identity & JWT
    jwt_secret_key: str = "dev-only-change-this-secret-key-at-least-32-chars-long"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 14
    oidc_issuer_url: str = ""
    oidc_client_id: str = ""

    # Private Object Storage (S3 / MinIO / Local)
    storage_backend: str = "local"
    local_storage_dir: str = str(Path(__file__).resolve().parents[3] / "data" / "storage")
    s3_endpoint_url: str = ""
    s3_bucket_name: str = "agent-pedagogique-private"
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_region: str = "eu-west-3"
    presigned_url_ttl_seconds: int = 300

    # Cache & Quotas
    redis_url: str = "redis://localhost:6379/0"
    rate_limit_requests_per_minute: int = 180
    max_concurrent_llm_generations: int = 100
    burst_max_llm_generations: int = 200

    # Async Queue
    queue_backend: str = "database"
    sqs_endpoint_url: str = ""
    sqs_queue_url: str = ""
    sqs_dlq_url: str = ""
    aws_region: str = "eu-west-3"

    # LLM & Embeddings
    llm_provider: str = "auto"  # auto | openai | mock
    openai_api_key: str = ""
    openai_chat_model: str = "gpt-4o-mini"
    openai_embedding_model: str = "text-embedding-3-small"
    embedding_space_id: str = "openai:text-embedding-3-small:1536:v1"
    embedding_dimensions: int = 1536
    llm_timeout_seconds: float = 35.0
    llm_max_retries: int = 2
    simulate_llm_outage: bool = False

    # Live Bidirectional Voice & Google Gemini Provider
    gemini_api_key: str = ""
    gemini_chat_model: str = "gemini-4-hydrogen"
    gemini_live_model: str = "gemini-3.8-live"
    gemini_use_vertexai: str = "auto"  # auto | true | false
    live_voice_max_session_minutes: int = 15

    # Configurable ingestion limits (P0 + activated multimodal extensions D-30)
    max_pdf_pages: int = 1000
    max_pdf_bytes: int = 200 * 1024 * 1024
    max_office_bytes: int = 200 * 1024 * 1024
    max_image_bytes: int = 50 * 1024 * 1024
    max_audio_bytes: int = 200 * 1024 * 1024
    max_video_bytes: int = 200 * 1024 * 1024
    max_video_duration_seconds: int = 1800
    video_keyframe_interval_seconds: int = 10

    # Cost guardrails (USD)
    monthly_ai_budget_usd: float = 500.0
    user_daily_token_quota: int = 100_000
    cost_alert_warn_pct: float = 70.0
    cost_alert_critical_pct: float = 90.0
    target_rag_cost_usd: float = 0.02
    target_pdf_ingestion_cost_usd: float = 0.15

    # Feature flags (Decision D-30: XLSX, Audio, Video & Live Voice activated per user approval)
    enable_p1_xlsx: bool = True
    enable_p1_audio: bool = True
    enable_p1_url_fetch: bool = False
    enable_p2_video: bool = True
    enable_p2_live_voice: bool = True
    web_search_enabled: bool = True
    diagram_search_enabled: bool = True
    commercial_mode: bool = Field(default=False, alias="COMMERCIAL_MODE")
    enable_phet_catalog: bool = Field(default=True, alias="ENABLE_PHET_CATALOG")

    # Production Security, SMTP, Antivirus & Observability
    metrics_auth_token: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "noreply@agent-pedagogique.local"
    smtp_use_tls: bool = True
    antivirus_mode: str = "heuristic_dev"  # clamav | heuristic_dev
    clamav_host: str = "127.0.0.1"
    clamav_port: int = 3310
    otel_exporter_otlp_endpoint: str = ""
    otel_service_name: str = "agent-pedagogique-api"
    trusted_proxies: str = ""

    @property
    def is_production(self) -> bool:
        return (self.app_env or "").strip().lower() == "production"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def trusted_proxy_list(self) -> List[str]:
        return [p.strip() for p in self.trusted_proxies.split(",") if p.strip()]

    def validate_production_security(self) -> None:
        """Fail fast on insecure defaults when APP_ENV=production."""
        if not self.is_production:
            return
        errors: List[str] = []
        if self.jwt_secret_key.startswith("dev-only") or len(self.jwt_secret_key) < 32:
            errors.append("JWT_SECRET_KEY doit être défini (>= 32 caractères, sans préfixe 'dev-only').")
        for name, dsn in (
            ("DATABASE_URL", self.database_url),
            ("DATABASE_WORKER_URL", self.database_worker_url),
            ("DATABASE_ADMIN_URL", self.database_admin_url),
        ):
            if "change_me_" in dsn or "postgres:postgres" in dsn:
                errors.append(f"{name} utilise des identifiants par défaut non sécurisés.")
        if not self.metrics_auth_token or not self.metrics_auth_token.strip():
            errors.append("METRICS_AUTH_TOKEN doit être défini en production.")
        if (self.antivirus_mode or "").strip().lower() != "clamav":
            errors.append("ANTIVIRUS_MODE doit être 'clamav' en production.")
        if (self.storage_backend or "").strip().lower() == "local":
            errors.append("STORAGE_BACKEND ne peut pas être 'local' en production.")
        if (
            (self.storage_backend or "").strip().lower() == "s3"
            and (self.s3_access_key_id or "").strip() == "minioadmin"
        ):
            errors.append("S3_ACCESS_KEY_ID ne peut pas utiliser 'minioadmin' en production.")
        if (self.llm_provider or "").strip().lower() == "mock" or self.effective_llm_provider == "mock-pedagogical-v2":
            errors.append(
                "LLM_PROVIDER ne peut pas être 'mock' ni 'mock-pedagogical-v2' en production."
            )
        if self.db_use_set_local_role is True:
            errors.append("DB_USE_SET_LOCAL_ROLE doit être false en production.")
        if not (self.smtp_host or "").strip():
            errors.append("SMTP_HOST doit être défini en production.")
        if "*" in self.cors_origin_list:
            errors.append("CORS_ORIGINS ne peut pas contenir '*' en production.")
        if "*" in self.trusted_proxy_list:
            errors.append("TRUSTED_PROXIES ne peut pas contenir '*' en production.")
        if errors:
            raise RuntimeError("Configuration de sécurité production invalide : " + " ".join(errors))

    @property
    def effective_llm_provider(self) -> str:
        if self.llm_provider == "mock":
            return "mock-pedagogical-v2"
        if self.llm_provider == "gemini" and self.gemini_api_key:
            return "gemini"
        if self.llm_provider == "openai" and self.openai_api_key:
            return "openai"
        if self.llm_provider == "auto":
            if self.gemini_api_key:
                return "gemini"
            if self.openai_api_key:
                return "openai"
        return "mock-pedagogical-v2"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
