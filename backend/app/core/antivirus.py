"""Antivirus scanning integration (ClamAV TCP INSTREAM + heuristic_dev EICAR fallback)."""

from __future__ import annotations

import logging
import socket
import struct
from typing import Tuple

from app.core.config import get_settings

EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

_logger = logging.getLogger("apm.antivirus")


class AntivirusUnavailableError(RuntimeError):
    """Raised when the configured antivirus engine is unreachable in fail-closed mode."""


class MalwareDetectedError(ValueError):
    """Raised when malware or an EICAR signature is detected in uploaded bytes."""


def scan_bytes_with_clamav(
    data: bytes,
    host: str = "127.0.0.1",
    port: int = 3310,
    timeout: float = 10.0,
) -> Tuple[bool, str]:
    """Scan bytes using ClamAV clamd TCP INSTREAM protocol."""
    chunk_size = 64 * 1024
    # Scale socket timeout for multi-tens/hundreds MB documents (up to 200 MB).
    effective_timeout = min(120.0, max(timeout, 15.0 + len(data) / (5 * 1024 * 1024)))
    try:
        with socket.create_connection((host, port), timeout=effective_timeout) as sock:
            sock.settimeout(effective_timeout)
            sock.sendall(b"zINSTREAM\0")
            view = memoryview(data)
            for offset in range(0, len(view), chunk_size):
                chunk = view[offset : offset + chunk_size]
                sock.sendall(struct.pack("!I", len(chunk)))
                sock.sendall(chunk)
            sock.sendall(struct.pack("!I", 0))

            chunks: list[bytes] = []
            while True:
                buf = sock.recv(4096)
                if not buf:
                    break
                chunks.append(buf)
                if b"\0" in buf:
                    break
    except (OSError, socket.timeout) as exc:
        raise AntivirusUnavailableError(f"Service antivirus ClamAV indisponible ({host}:{port}): {exc}") from exc

    raw_resp = b"".join(chunks).rstrip(b"\0").decode("utf-8", errors="replace").strip()
    if not raw_resp:
        raise AntivirusUnavailableError("Réponse vide du démon ClamAV.")
    if raw_resp.endswith("OK"):
        return True, "OK"
    if "FOUND" in raw_resp:
        return False, raw_resp
    raise AntivirusUnavailableError(f"Réponse ClamAV inattendue : {raw_resp}")


def run_antivirus_scan(data: bytes) -> None:
    """Run antivirus check according to ANTIVIRUS_MODE (`clamav` | `heuristic_dev`)."""
    settings = get_settings()
    mode = (settings.antivirus_mode or "heuristic_dev").strip().lower()
    if settings.is_production and mode != "clamav":
        raise AntivirusUnavailableError(
            "Service antivirus ClamAV obligatoire en production (mode non-clamav refusé)."
        )

    if mode == "clamav":
        try:
            clean, detail = scan_bytes_with_clamav(
                data,
                host=settings.clamav_host,
                port=settings.clamav_port,
            )
        except AntivirusUnavailableError:
            if settings.is_production:
                raise
            _logger.warning("ClamAV unreachable in %s mode; falling back to heuristic EICAR scan.", settings.app_env)
            if EICAR_SIGNATURE in data:
                raise MalwareDetectedError(
                    "Fichier bloqué en quarantaine : signature malware détectée (scan antivirus)."
                )
            return

        if not clean:
            raise MalwareDetectedError(
                f"Fichier bloqué en quarantaine : malware détecté par ClamAV ({detail})."
            )
        return

    if EICAR_SIGNATURE in data:
        raise MalwareDetectedError(
            "Fichier bloqué en quarantaine : signature malware détectée (scan antivirus)."
        )
