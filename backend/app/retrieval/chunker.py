"""Deterministic document chunker with exact SourceBlock <-> Chunk offset mapping (F-007)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class BlockInput:
    source_block_id: str
    resource_page_id: Optional[str]
    page_number: int
    text_content: str
    extraction_confidence: Optional[float]
    review_required: bool


@dataclass
class ChunkBlockMapping:
    source_block_id: str
    sequence_no: int
    char_start: int
    char_end: int


@dataclass
class ChunkOutput:
    chunk_index: int
    resource_page_id: Optional[str]
    chunk_text: str
    token_count: int
    mappings: List[ChunkBlockMapping] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)


def estimate_tokens(text: str) -> int:
    return max(1, len((text or "").split()))


def build_chunks_with_block_mappings(
    blocks: List[BlockInput],
    *,
    max_chars: int = 900,
    overlap_chars: int = 120,
) -> List[ChunkOutput]:
    """Create searchable chunks with controlled overlap and exact SourceBlock char offsets.

    Blocks with empty text are skipped. Low-confidence blocks (<0.70 or None) are flagged
    in chunk metadata so retrieval/verifier can exclude them as sole certain evidence.
    """
    chunks: List[ChunkOutput] = []
    chunk_index = 0

    current_texts: List[str] = []
    current_mappings: List[ChunkBlockMapping] = []
    current_page_id: Optional[str] = None
    current_len = 0
    low_conf_present = False

    def flush_chunk() -> None:
        nonlocal chunk_index, current_texts, current_mappings, current_page_id, current_len, low_conf_present
        if not current_texts:
            return
        full_text = "\n\n".join(current_texts).strip()
        if full_text:
            chunks.append(
                ChunkOutput(
                    chunk_index=chunk_index,
                    resource_page_id=current_page_id,
                    chunk_text=full_text,
                    token_count=estimate_tokens(full_text),
                    mappings=list(current_mappings),
                    metadata={"has_low_confidence_block": low_conf_present},
                )
            )
            chunk_index += 1
        current_texts = []
        current_mappings = []
        current_page_id = None
        current_len = 0
        low_conf_present = False

    for blk in blocks:
        text = (blk.text_content or "").strip()
        if not text:
            continue

        is_low = blk.extraction_confidence is None or blk.extraction_confidence < 0.70

        # If a single block exceeds max_chars, slice it with overlap keeping exact char offsets inside the block
        if len(text) > max_chars:
            flush_chunk()
            start = 0
            while start < len(text):
                end = min(len(text), start + max_chars)
                # Prefer breaking at a whitespace boundary
                if end < len(text):
                    ws = text.rfind(" ", start + max_chars // 2, end)
                    if ws > start:
                        end = ws
                slice_txt = text[start:end].strip()
                if slice_txt:
                    chunks.append(
                        ChunkOutput(
                            chunk_index=chunk_index,
                            resource_page_id=blk.resource_page_id,
                            chunk_text=slice_txt,
                            token_count=estimate_tokens(slice_txt),
                            mappings=[
                                ChunkBlockMapping(
                                    source_block_id=blk.source_block_id,
                                    sequence_no=0,
                                    char_start=start,
                                    char_end=end,
                                )
                            ],
                            metadata={"has_low_confidence_block": is_low},
                        )
                    )
                    chunk_index += 1
                if end >= len(text):
                    break
                start = max(start + 1, end - overlap_chars)
            continue

        # Otherwise pack blocks together up to max_chars (same page preferred)
        if current_texts and (
            current_len + len(text) + 2 > max_chars
            or (current_page_id and blk.resource_page_id and current_page_id != blk.resource_page_id)
        ):
            # Preserve overlap from last block if small enough
            prev_last_text = current_texts[-1]
            prev_last_map = current_mappings[-1]
            flush_chunk()
            if overlap_chars > 0 and len(prev_last_text) <= overlap_chars * 2:
                tail_start = max(0, len(prev_last_text) - overlap_chars)
                tail_text = prev_last_text[tail_start:].strip()
                if tail_text:
                    current_texts.append(tail_text)
                    current_mappings.append(
                        ChunkBlockMapping(
                            source_block_id=prev_last_map.source_block_id,
                            sequence_no=0,
                            char_start=prev_last_map.char_start + tail_start,
                            char_end=prev_last_map.char_end,
                        )
                    )
                    current_len = len(tail_text)

        if current_page_id is None:
            current_page_id = blk.resource_page_id
        current_texts.append(text)
        current_mappings.append(
            ChunkBlockMapping(
                source_block_id=blk.source_block_id,
                sequence_no=len(current_mappings),
                char_start=0,
                char_end=len(text),
            )
        )
        current_len += len(text) + 2
        low_conf_present = low_conf_present or is_low

    flush_chunk()
    return chunks
