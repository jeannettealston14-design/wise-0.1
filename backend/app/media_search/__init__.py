"""Dynamic grounded diagram synthesis and safe Wikimedia Commons educational search (Lot C)."""

from app.media_search.service import (
    ALLOWED_DIAGRAM_KINDS,
    ALLOWED_WIKIMEDIA_HOSTS,
    ALLOWED_WIKIMEDIA_MIMES,
    WIKIMEDIA_API_URL,
    WIKIMEDIA_USER_AGENT,
    build_citations_from_candidates,
    build_grounded_diagram_spec,
    classify_diagram_kind,
    generate_diagram_spec,
    search_wikimedia_diagrams,
)

__all__ = [
    "ALLOWED_DIAGRAM_KINDS",
    "ALLOWED_WIKIMEDIA_HOSTS",
    "ALLOWED_WIKIMEDIA_MIMES",
    "WIKIMEDIA_API_URL",
    "WIKIMEDIA_USER_AGENT",
    "build_citations_from_candidates",
    "build_grounded_diagram_spec",
    "classify_diagram_kind",
    "generate_diagram_spec",
    "search_wikimedia_diagrams",
]
