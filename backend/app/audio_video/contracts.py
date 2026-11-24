"""Module 4 — Audio & Video Analyst (P1/P2 contracts) + OWASP SSRF URL Fetcher Validator (P1).

Per CDC v2.0 (D-05, D-06, D-07, D-11):
- Audio transcription + non-identifying diarization (`speaker_1`, `speaker_2`) is P1.
- Video audio+keyframe timestamped analysis is P2.
- Direct HTTPS file fetch (no general web scraping, no iframe) is P1 with OWASP SSRF protections.
- Real-time bidirectional voice tutoring (F-025) is P2.
"""

from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass, field
from typing import List, Optional
from urllib.parse import urlparse

from app.core.config import get_settings


class FeatureDeferredError(RuntimeError):
    """Raised when a P1/P2 capability is invoked while disabled in MVP P0."""


@dataclass
class TranscriptSegmentContract:
    segment_index: int
    start_ms: int
    end_ms: int
    transcript_text: str
    speaker_label: str = "speaker_1"  # Technical non-nominative speaker ID
    speaker_index: Optional[int] = 0
    transcription_confidence: Optional[float] = None
    diarization_confidence: Optional[float] = None
    language_code: str = "fr"


@dataclass
class VideoKeyframeContract:
    frame_number: int
    timestamp_ms: int
    storage_key: str
    visual_summary: str
    ocr_text: Optional[str] = None
    extraction_confidence: Optional[float] = None


@dataclass
class LiveVoiceSessionContract:
    """P2 bidirectional real-time voice contract (F-025)."""

    session_id: str
    course_id: Optional[str] = None
    resource_version_ids: List[str] = field(default_factory=list)
    tutor_mode: str = "explain"
    sample_rate_hz: int = 16000
    status: str = "p2_not_enabled"


class SSRFBlockedError(ValueError):
    """Raised when a URL violates OWASP SSRF protections (CDC §6.5 & F-023)."""


BLOCKED_HOSTNAMES = {"localhost", "metadata.google.internal", "metadata", "169.254.169.254"}


def _is_public_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return False
    # Explicitly block AWS/GCP/Azure link-local metadata IP
    if str(ip) == "169.254.169.254":
        return False
    return True


def validate_safe_https_url(url: str, *, resolve_dns: bool = True) -> str:
    """Validate an HTTPS direct-file URL per OWASP SSRF Prevention Cheat Sheet (F-023)."""
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() != "https":
        raise SSRFBlockedError("Seul le schéma HTTPS est autorisé pour l'import par URL.")
    if not parsed.hostname:
        raise SSRFBlockedError("Nom d'hôte manquant dans l'URL.")
    host = parsed.hostname.lower().rstrip(".")
    if host in BLOCKED_HOSTNAMES or host.endswith(".local") or host.endswith(".internal"):
        raise SSRFBlockedError(f"Hôte interne ou métadonnées cloud interdit : {host}")
    if parsed.username or parsed.password:
        raise SSRFBlockedError("Les identifiants embarqués dans l'URL sont interdits.")

    # Direct IP literal check (parse first so SSRFBlockedError is never caught by ValueError)
    parsed_ip = None
    try:
        parsed_ip = ipaddress.ip_address(host)
    except ValueError:
        parsed_ip = None

    if parsed_ip is not None:
        if not _is_public_ip(host):
            raise SSRFBlockedError(f"Adresse IP privée, loopback ou réservée bloquée : {host}")
        return url.strip()

    if resolve_dns:
        try:
            infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise SSRFBlockedError(f"Résolution DNS impossible pour {host}.") from exc
        for info in infos:
            resolved_ip = info[4][0]
            if not _is_public_ip(resolved_ip):
                raise SSRFBlockedError(f"Résolution DNS vers une IP non publique bloquée ({resolved_ip}).")

    return url.strip()


def transcribe_audio_p1(*args, **kwargs) -> List[TranscriptSegmentContract]:
    if not get_settings().enable_p1_audio:
        raise FeatureDeferredError(
            "La transcription audio avec diarisation (F-022) est planifiée en P1 (décision D-05)."
        )
    raise NotImplementedError("Configurez un fournisseur ASR/diarisation pour activer le pipeline P1 audio.")


def analyze_video_p2(*args, **kwargs) -> List[VideoKeyframeContract]:
    if not get_settings().enable_p2_video:
        raise FeatureDeferredError(
            "L'analyse vidéo horodatée avec extraction d'images-clés (F-024) est planifiée en P2 (décision D-05)."
        )
    raise NotImplementedError("Configurez les workers vidéo/ASR pour activer le pipeline P2 vidéo.")
