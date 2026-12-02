"""Module 5 — Hybrid Pedagogical Evidence Retriever (ACL/RLS + FTS french + pgvector + RRF + rerank).

Implements CDC §8.1 strictly:
1. Filter resources by PostgreSQL RLS + course/resource scope + published active version
   (historical versions NEVER selected unless explicitly requested via `resource_version_id`).
2. Extract lexical candidates (PostgreSQL FTS `french` / `simple`) and vector candidates (pgvector cosine)
   strictly within the active `embedding_space_id` (excluding legacy unverified embeddings).
3. Merge ranks using Reciprocal Rank Fusion (RRF, k=60).
4. Rerank top 20 candidates using initial weights:
   45% normalized semantic similarity + 30% lexical rank + 15% term/objective coverage + 10% latest version pref.
5. Map each chunk to its exact `source_blocks` via `resource_chunk_blocks` and expose `extraction_confidence`.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, Optional, Sequence

import psycopg

from app.core.config import get_settings
from app.retrieval.embeddings import embed_texts, format_pgvector
from app.verifier.critic import EvidenceCandidate


def _terms(text: str) -> set[str]:
    nfkd = unicodedata.normalize("NFKD", text or "")
    clean = "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()
    return {t for t in re.findall(r"[a-z0-9]{3,}", clean)}


def retrieve_evidence(
    conn: psycopg.Connection,
    *,
    query: str,
    course_id: Optional[str] = None,
    resource_ids: Optional[Sequence[str]] = None,
    explicit_version_id: Optional[str] = None,
    objective_text: Optional[str] = None,
    top_k: int = 6,
) -> List[EvidenceCandidate]:
    """Run hybrid ACL-enforced retrieval on an active RLS-scoped transaction."""
    if not (query or "").strip():
        return []
    settings = get_settings()
    space_id = settings.embedding_space_id
    top_k = max(1, min(8, top_k))

    emb_res = embed_texts([query])
    q_vec = format_pgvector(emb_res.vectors[0])

    raw_words = re.findall(r"[a-zA-Zàâäéèêëîïôöùûüç0-9]{3,}", (query or "").lower())
    relaxed_terms = sorted(_terms(query) | set(raw_words))
    or_query = " | ".join(relaxed_terms[:12])

    params: Dict[str, object] = {
        "space_id": space_id,
        "query_text": query,
        "or_query": or_query,
        "q_vec": q_vec,
        "cand_limit": 20,
        "explicit_version_id": explicit_version_id,
        "course_id": course_id,
        "resource_ids": list(resource_ids) if resource_ids else None,
    }

    # 1. Lexical FTS candidates (French regconfig + fallback simple + relaxed OR terms)
    fts_sql = """
        SELECT
            rc.id AS chunk_id,
            rc.resource_id,
            rc.resource_version_id,
            rc.chunk_text,
            lr.title AS resource_title,
            rv.version_no,
            (rc.resource_version_id = lr.current_version_id) AS is_latest_version,
            GREATEST(
                ts_rank_cd(rc.search_vector, websearch_to_tsquery('french', %(query_text)s)),
                ts_rank_cd(rc.search_vector, websearch_to_tsquery('simple', %(query_text)s)),
                COALESCE(0.75 * ts_rank_cd(rc.search_vector, to_tsquery('french', NULLIF(%(or_query)s, ''))), 0.0),
                COALESCE(0.75 * ts_rank_cd(rc.search_vector, to_tsquery('simple', NULLIF(%(or_query)s, ''))), 0.0)
            ) AS lex_rank
        FROM resource_chunks rc
        JOIN resource_versions rv ON rv.id = rc.resource_version_id
        JOIN learning_resources lr ON lr.id = rc.resource_id
        WHERE rc.embedding_space_id = %(space_id)s
          AND rc.source_mapping_status = 'mapped'
          AND (
              (%(explicit_version_id)s::uuid IS NOT NULL AND rc.resource_version_id = %(explicit_version_id)s::uuid)
              OR (%(explicit_version_id)s::uuid IS NULL AND rc.resource_version_id = lr.current_version_id AND rv.published_at IS NOT NULL)
          )
          AND (%(course_id)s::uuid IS NULL OR lr.course_id = %(course_id)s::uuid)
          AND (%(resource_ids)s::uuid[] IS NULL OR lr.id = ANY(%(resource_ids)s::uuid[]))
          AND (
              rc.search_vector @@ websearch_to_tsquery('french', %(query_text)s)
              OR rc.search_vector @@ websearch_to_tsquery('simple', %(query_text)s)
              OR (%(or_query)s <> '' AND rc.search_vector @@ to_tsquery('french', NULLIF(%(or_query)s, '')))
              OR (%(or_query)s <> '' AND rc.search_vector @@ to_tsquery('simple', NULLIF(%(or_query)s, '')))
          )
        ORDER BY lex_rank DESC
        LIMIT %(cand_limit)s
    """

    # 2. Vector cosine candidates (pgvector <=>)
    vec_sql = """
        SELECT
            rc.id AS chunk_id,
            rc.resource_id,
            rc.resource_version_id,
            rc.chunk_text,
            lr.title AS resource_title,
            rv.version_no,
            (rc.resource_version_id = lr.current_version_id) AS is_latest_version,
            1.0 - (rc.embedding <=> %(q_vec)s::vector) AS vec_sim
        FROM resource_chunks rc
        JOIN resource_versions rv ON rv.id = rc.resource_version_id
        JOIN learning_resources lr ON lr.id = rc.resource_id
        WHERE rc.embedding_space_id = %(space_id)s
          AND rc.source_mapping_status = 'mapped'
          AND (
              (%(explicit_version_id)s::uuid IS NOT NULL AND rc.resource_version_id = %(explicit_version_id)s::uuid)
              OR (%(explicit_version_id)s::uuid IS NULL AND rc.resource_version_id = lr.current_version_id AND rv.published_at IS NOT NULL)
          )
          AND (%(course_id)s::uuid IS NULL OR lr.course_id = %(course_id)s::uuid)
          AND (%(resource_ids)s::uuid[] IS NULL OR lr.id = ANY(%(resource_ids)s::uuid[]))
          AND rc.embedding IS NOT NULL
        ORDER BY rc.embedding <=> %(q_vec)s::vector ASC
        LIMIT %(cand_limit)s
    """

    with conn.cursor() as cur:
        cur.execute(fts_sql, params)
        fts_rows = cur.fetchall()
        cur.execute(vec_sql, params)
        vec_rows = cur.fetchall()

    # 3. Merge ranks via Reciprocal Rank Fusion (RRF, k=60)
    k_rrf = 60.0
    merged: Dict[str, Dict[str, object]] = {}

    for rank, row in enumerate(fts_rows, start=1):
        cid = str(row["chunk_id"])
        entry = merged.setdefault(
            cid,
            {
                "chunk_id": cid,
                "resource_id": str(row["resource_id"]),
                "resource_version_id": str(row["resource_version_id"]),
                "chunk_text": row["chunk_text"],
                "resource_title": row["resource_title"] or "Support de cours",
                "version_no": int(row["version_no"]),
                "is_latest_version": bool(row["is_latest_version"]),
                "lex_rank": 0.0,
                "vec_sim": 0.0,
                "rrf": 0.0,
            },
        )
        entry["lex_rank"] = float(row["lex_rank"] or 0.0)
        entry["rrf"] = float(entry["rrf"]) + 1.0 / (k_rrf + rank)

    for rank, row in enumerate(vec_rows, start=1):
        cid = str(row["chunk_id"])
        entry = merged.setdefault(
            cid,
            {
                "chunk_id": cid,
                "resource_id": str(row["resource_id"]),
                "resource_version_id": str(row["resource_version_id"]),
                "chunk_text": row["chunk_text"],
                "resource_title": row["resource_title"] or "Support de cours",
                "version_no": int(row["version_no"]),
                "is_latest_version": bool(row["is_latest_version"]),
                "lex_rank": 0.0,
                "vec_sim": 0.0,
                "rrf": 0.0,
            },
        )
        entry["vec_sim"] = max(0.0, min(1.0, float(row["vec_sim"] or 0.0)))
        entry["rrf"] = float(entry["rrf"]) + 1.0 / (k_rrf + rank)

    if not merged:
        return []

    # 4. Rerank top 20 candidates per CDC §8.1 weights (45% sem, 30% lex, 15% term/obj, 10% latest ver)
    top20 = sorted(merged.values(), key=lambda x: float(x["rrf"]), reverse=True)[:20]
    max_lex = max((float(x["lex_rank"]) for x in top20), default=0.0)
    q_terms = _terms(query) | _terms(objective_text or "")

    for item in top20:
        sem_norm = max(0.0, min(1.0, float(item["vec_sim"])))
        lex_norm = (float(item["lex_rank"]) / max_lex) if max_lex > 0 else 0.0
        chunk_terms = _terms(str(item["chunk_text"]))
        term_cov = (len(q_terms & chunk_terms) / len(q_terms)) if q_terms else 0.0
        latest_pref = 1.0 if item["is_latest_version"] else 0.0
        final_score = 0.45 * sem_norm + 0.30 * lex_norm + 0.15 * term_cov + 0.10 * latest_pref
        item["final_score"] = round(final_score, 4)

    ranked = sorted(top20, key=lambda x: float(x["final_score"]), reverse=True)[:top_k]

    # 5. Resolve exact SourceBlocks via resource_chunk_blocks (F-007)
    chunk_ids = [str(r["chunk_id"]) for r in ranked]
    block_sql = """
        SELECT
            rcb.chunk_id,
            sb.id AS source_block_id,
            sb.text_content,
            sb.extraction_confidence,
            sb.review_required,
            rp.page_number,
            rcb.sequence_no
        FROM resource_chunk_blocks rcb
        JOIN source_blocks sb ON sb.id = rcb.source_block_id
        LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
        WHERE rcb.chunk_id = ANY(%s::uuid[])
        ORDER BY rcb.chunk_id, rcb.sequence_no ASC
    """
    blocks_by_chunk: Dict[str, List[dict]] = {}
    with conn.cursor() as cur:
        cur.execute(block_sql, (chunk_ids,))
        for row in cur.fetchall():
            blocks_by_chunk.setdefault(str(row["chunk_id"]), []).append(row)

    results: List[EvidenceCandidate] = []
    seen_blocks: set[str] = set()
    for item in ranked:
        cid = str(item["chunk_id"])
        mapped_blocks = blocks_by_chunk.get(cid, [])
        for blk in mapped_blocks:
            bid = str(blk["source_block_id"])
            if bid in seen_blocks:
                continue
            seen_blocks.add(bid)
            conf = float(blk["extraction_confidence"]) if blk["extraction_confidence"] is not None else None
            results.append(
                EvidenceCandidate(
                    source_block_id=bid,
                    resource_id=str(item["resource_id"]),
                    resource_version_id=str(item["resource_version_id"]),
                    resource_title=str(item["resource_title"]),
                    version_no=int(item["version_no"]),
                    page_number=int(blk["page_number"]) if blk["page_number"] is not None else None,
                    chunk_id=cid,
                    text=str(blk["text_content"] or item["chunk_text"]),
                    retrieval_score=float(item["final_score"]),
                    extraction_confidence=conf,
                    review_required=bool(blk["review_required"]),
                )
            )
            if len(results) >= top_k:
                break
        if len(results) >= top_k:
            break

    return results
