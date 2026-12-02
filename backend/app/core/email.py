"""Transactional SMTP email delivery (verification, password reset, guardian confirmation)."""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings

_logger = logging.getLogger("apm.email")


def send_transactional_email(to_email: str, subject: str, body_text: str) -> bool:
    """Send a plain-text transactional email via SMTP.

    In production, raises RuntimeError if SMTP_HOST is missing.
    In non-production environments without SMTP_HOST, logs cleanly and returns False.
    """
    settings = get_settings()
    if not settings.smtp_host or not settings.smtp_host.strip():
        if settings.app_env == "production":
            raise RuntimeError("SMTP_HOST doit être configuré en production pour envoyer des e-mails.")
        _logger.info("Simulated transactional email to=%s subject=%r", to_email, subject)
        return False

    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body_text)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_user:
            server.login(settings.smtp_user, settings.smtp_password)
        server.send_message(msg)
    return True
