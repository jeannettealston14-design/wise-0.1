"""Extension router registry for v2.2 convergence modules (Lots B1..B5).

Provides a clean, conflict-free plug-in point in ``app.main`` so future feature lots
(``app.brain.routes``, ``app.cas.routes``, ``app.compositions.routes``, etc.) register
automatically without colliding on ``backend/app/main.py``.
"""

from __future__ import annotations

import importlib
import logging
from typing import Sequence

from fastapi import FastAPI

_logger = logging.getLogger("apm.extensions")

LOT_B_ROUTER_MODULES: tuple[str, ...] = (
    "app.brain.routes",
    "app.cas.routes",
    "app.compositions.routes",
    "app.study_sheets.routes",
    "app.exam_bank.routes",
    "app.media_search.routes",
)
LOT_B_EXTENSION_MODULES = LOT_B_ROUTER_MODULES


def register_lot_b_routers(
    app: FastAPI,
    api_prefix: str = "/api/v1",
    *,
    prefix: str | None = None,
    modules: Sequence[str] = LOT_B_ROUTER_MODULES,
) -> list[str]:
    """Import and mount optional Lot B extension routers that exist on disk.

    Missing extension packages/modules themselves are skipped cleanly so Lot A boots
    independently, while broken internal imports inside an installed extension still raise.
    """
    mounted: list[str] = []
    for mod_path in modules:
        try:
            mod = importlib.import_module(mod_path)
        except ModuleNotFoundError as exc:
            # Skip only when the target extension module (or its immediate package) isn't present yet.
            missing_name = exc.name or ""
            if missing_name == mod_path or mod_path.startswith(missing_name + "."):
                _logger.debug("Extension module %s not installed yet; skipping.", mod_path)
                continue
            raise
        router = getattr(mod, "router", None)
        if router is None:
            _logger.warning("Extension module %s has no `router` attribute; skipped.", mod_path)
            continue
        mount_prefix = prefix if prefix is not None else api_prefix
        app.include_router(router, prefix=mount_prefix)
        mounted.append(mod_path)
        _logger.info("Mounted Lot B extension router: %s", mod_path)
    return mounted
