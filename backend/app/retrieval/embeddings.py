"""1536-dimensional embedding gateway (OpenAI text-embedding-3-small + explicit deterministic fallback).

Decision D-14:
- Fixed dimension 1536 for MVP (`openai:text-embedding-3-small:1536:v1`).
- Never mix vectors from different spaces in the same HNSW index.
- When OPENAI_API_KEY is absent, uses a deterministic unit-normalized 1536-dim French/multilingual
  feature-hashing vector explicitly tagged as `mock-embedding-1536` so pgvector cosine search works
  reproducibly in offline/local tests without pretending to be OpenAI.
"""

from __future__ import annotations

import hashlib
import math
import re
import unicodedata
from dataclasses import dataclass
from typing import List

from app.core.config import get_settings

TOKEN_RE = re.compile(r"[a-z0-9]{2,}")


@dataclass(frozen=True)
class EmbeddingResult:
    vectors: List[List[float]]
    model_name: str
    space_id: str
    dimensions: int
    is_simulated: bool
    input_tokens: int


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()


def _deterministic_vector_1536(text: str, dims: int = 1536) -> List[float]:
    """Deterministic unit-normalized sparse semantic hashing (word stems + char trigrams)."""
    vec = [0.0] * dims
    clean = _strip_accents(text)
    tokens = TOKEN_RE.findall(clean)
    if not tokens:
        vec[0] = 1.0
        return vec

    features: List[tuple[str, float]] = []
    for tok in tokens:
        features.append((f"w:{tok}", 2.0))
        if len(tok) >= 4:
            features.append((f"s:{tok[:5]}", 1.5))
        padded = f"^{tok}$"
        for i in range(max(0, len(padded) - 2)):
            features.append((f"g:{padded[i:i+3]}", 0.6))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % dims
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        vec[0] = 1.0
        return vec
    return [round(v / norm, 6) for v in vec]


def format_pgvector(vec: List[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _embed_with_gemini(texts: List[str], *, api_key: str, use_vertexai: str, dims: int) -> List[List[float]]:
    from google import genai
    from google.genai import types

    use_vertex = (
        use_vertexai == "true"
        or (use_vertexai == "auto" and api_key.startswith("AQ."))
    )
    client = genai.Client(vertexai=True, api_key=api_key) if use_vertex else genai.Client(api_key=api_key)
    vectors: List[List[float]] = []
    # Batch in chunks of 100 to respect Gemini embed_content payload limits
    for start in range(0, len(texts), 100):
        batch = texts[start : start + 100]
        resp = client.models.embed_content(
            model="gemini-embedding-001",
            contents=batch,
            config=types.EmbedContentConfig(output_dimensionality=dims),
        )
        embeddings = resp.embeddings or []
        if len(embeddings) != len(batch):
            raise RuntimeError(
                f"Gemini embedding count mismatch: expected {len(batch)}, got {len(embeddings)}"
            )
        vectors.extend(list(item.values or []) for item in embeddings)
    return vectors


def embed_texts(texts: List[str]) -> EmbeddingResult:
    settings = get_settings()
    dims = settings.embedding_dimensions
    space_id = settings.embedding_space_id
    est_tokens = sum(max(1, len((t or "").split())) for t in texts)
    is_prod = settings.app_env == "production"

    if not texts:
        return EmbeddingResult(
            vectors=[],
            model_name=settings.effective_llm_provider,
            space_id=space_id,
            dimensions=dims,
            is_simulated=(settings.effective_llm_provider == "mock-pedagogical-v2"),
            input_tokens=0,
        )

    if settings.simulate_llm_outage:
        if is_prod:
            raise RuntimeError("Service d'embeddings indisponible en production (simulate_llm_outage=True).")
        return EmbeddingResult(
            vectors=[_deterministic_vector_1536(t, dims=dims) for t in texts],
            model_name="mock-embedding-1536",
            space_id=space_id,
            dimensions=dims,
            is_simulated=True,
            input_tokens=est_tokens,
        )

    provider = settings.effective_llm_provider

    if provider == "gemini" and settings.gemini_api_key:
        try:
            vecs = _embed_with_gemini(
                texts,
                api_key=settings.gemini_api_key,
                use_vertexai=settings.gemini_use_vertexai,
                dims=dims,
            )
            return EmbeddingResult(
                vectors=vecs,
                model_name="gemini-embedding-001",
                space_id=space_id,
                dimensions=dims,
                is_simulated=False,
                input_tokens=est_tokens,
            )
        except Exception as exc:
            if is_prod:
                raise RuntimeError(f"Échec du fournisseur d'embeddings Gemini en production : {exc}") from exc

    if provider == "openai" and settings.openai_api_key:
        try:
            import httpx

            with httpx.Client(timeout=settings.llm_timeout_seconds) as client:
                resp = client.post(
                    "https://api.openai.com/v1/embeddings",
                    headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                    json={"model": settings.openai_embedding_model, "input": texts, "dimensions": dims},
                )
                resp.raise_for_status()
                body = resp.json()
                vecs = [item["embedding"] for item in sorted(body["data"], key=lambda x: x["index"])]
                usage = body.get("usage", {}).get("prompt_tokens", est_tokens)
                return EmbeddingResult(
                    vectors=vecs,
                    model_name=settings.openai_embedding_model,
                    space_id=space_id,
                    dimensions=dims,
                    is_simulated=False,
                    input_tokens=int(usage),
                )
        except Exception as exc:
            # Fall back transparently to deterministic local embeddings only in non-production dev/tests
            if is_prod:
                raise RuntimeError(f"Échec du fournisseur d'embeddings OpenAI en production : {exc}") from exc

    if is_prod:
        raise RuntimeError(
            "Aucun fournisseur d'embeddings réel configuré en production (OPENAI_API_KEY ou GEMINI_API_KEY requis)."
        )

    return EmbeddingResult(
        vectors=[_deterministic_vector_1536(t, dims=dims) for t in texts],
        model_name="mock-embedding-1536",
        space_id=space_id,
        dimensions=dims,
        is_simulated=True,
        input_tokens=est_tokens,
    )
