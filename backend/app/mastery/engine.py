"""Module 9 — Memory & Mastery Engine (100% deterministic, versioned, never LLM-invented).

Implements the exact formula and state machine from Cahier des Charges v2.0 (§8.4, §8.5, §8.6).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

ALGORITHM_VERSION = "mastery-v2.0"

DIFFICULTY_WEIGHTS: Dict[str, float] = {
    "easy": 0.85,
    "standard": 1.00,
    "advanced": 1.15,
}

ASSISTANCE_FACTORS: Dict[str, float] = {
    "none": 1.00,
    "hint": 0.75,
    "guided": 0.45,
    "solution_viewed": 0.20,
}

# Decision D-28: tutor_guided explicitly weighted at 0.70 between diagnostic (0.50) and quiz (0.80).
SOURCE_WEIGHTS: Dict[str, float] = {
    "diagnostic": 0.50,
    "tutor_guided": 0.70,
    "quiz": 0.80,
    "independent_practice": 1.00,
    "teacher_grade": 1.20,
}

HALF_LIFE_DAYS = 30.0
RECENT_WINDOW_DAYS = 30.0


@dataclass(frozen=True)
class EvidencePoint:
    question_fingerprint: str
    score_ratio: float          # p_i in [0, 1]
    difficulty_weight: float    # d_i
    assistance_factor: float    # a_i
    source_weight: float        # s_i
    occurred_at: datetime
    session_key: str            # tutor_session_id, attempt_id, or day bucket


@dataclass(frozen=True)
class MasteryComputation:
    mastery_score: float
    confidence_score: float
    effective_evidence_weight: float
    evidence_count: int
    distinct_questions: int
    distinct_sessions: int
    has_recent_evidence: bool
    mastery_state: str          # not_assessed | to_review | in_progress | mastered | revalidate
    algorithm_version: str
    next_review_at: Optional[datetime]
    review_interval_days: int
    review_stage: int


def recency_factor(occurred_at: datetime, now: datetime) -> float:
    if occurred_at.tzinfo is None:
        occurred_at = occurred_at.replace(tzinfo=timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    age_days = max(0.0, (now - occurred_at).total_seconds() / 86400.0)
    return math.exp(-math.log(2.0) * age_days / HALF_LIFE_DAYS)


def compute_mastery(
    evidences: Sequence[EvidencePoint],
    *,
    now: Optional[datetime] = None,
    previous_state: Optional[str] = None,
) -> MasteryComputation:
    """Deterministically compute mastery score, confidence, state, and next review schedule.

    Anti-inflation rule (§8.4): repeated attempts of the exact same `question_fingerprint`
    are grouped/capped so a single repeated item cannot inflate effective weight or
    distinct-question counts.
    """
    ref_now = now or datetime.now(timezone.utc)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=timezone.utc)

    if not evidences:
        return MasteryComputation(
            mastery_score=0.0,
            confidence_score=0.0,
            effective_evidence_weight=0.0,
            evidence_count=0,
            distinct_questions=0,
            distinct_sessions=0,
            has_recent_evidence=False,
            mastery_state="not_assessed",
            algorithm_version=ALGORITHM_VERSION,
            next_review_at=None,
            review_interval_days=1,
            review_stage=0,
        )

    # Group by question_fingerprint to prevent score inflation from repeating the same question.
    grouped: Dict[str, List[Tuple[EvidencePoint, float, float]]] = {}
    sessions: Set[str] = set()
    has_recent = False

    for ev in evidences:
        p_i = max(0.0, min(1.0, float(ev.score_ratio)))
        t_i = recency_factor(ev.occurred_at, ref_now)
        w_i = float(ev.difficulty_weight) * float(ev.assistance_factor) * float(ev.source_weight) * t_i
        grouped.setdefault(ev.question_fingerprint, []).append((ev, p_i, w_i))
        sessions.add(ev.session_key)
        occ = ev.occurred_at if ev.occurred_at.tzinfo else ev.occurred_at.replace(tzinfo=timezone.utc)
        if (ref_now - occ).total_seconds() <= RECENT_WINDOW_DAYS * 86400.0:
            has_recent = True

    sum_w = 0.0
    sum_wp = 0.0
    for fp, entries in grouped.items():
        # Sort most recent first; retain full weight of most recent attempt, cap repeated
        # attempts of the exact same item so the group's total weight never exceeds 1.0x the max single attempt.
        entries_sorted = sorted(
            entries,
            key=lambda x: x[0].occurred_at if x[0].occurred_at.tzinfo else x[0].occurred_at.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        max_single_w = max(w for _, _, w in entries_sorted)
        raw_w = 0.0
        raw_wp = 0.0
        for idx, (_, p_i, w_i) in enumerate(entries_sorted):
            decay = 0.5**idx
            raw_w += w_i * decay
            raw_wp += (w_i * decay) * p_i
        if raw_w > 0:
            effective_group_w = min(raw_w, max_single_w)
            group_avg_p = raw_wp / raw_w
            sum_w += effective_group_w
            sum_wp += effective_group_w * group_avg_p

    mastery_score = round(100.0 * (1.0 + sum_wp) / (2.0 + sum_w), 2)
    confidence_score = round(100.0 * sum_w / (sum_w + 5.0), 2)
    distinct_questions = len(grouped)
    distinct_sessions = len(sessions)

    # Check if historically mastered (even before 30-day decay) to trigger `revalidate`.
    was_mastered = previous_state == "mastered"
    if not was_mastered and not has_recent and distinct_questions >= 5 and distinct_sessions >= 2:
        # Check historical score at latest evidence date
        latest_dt = max(
            (e.occurred_at if e.occurred_at.tzinfo else e.occurred_at.replace(tzinfo=timezone.utc))
            for e in evidences
        )
        hist = compute_mastery(evidences, now=latest_dt, previous_state=None)
        if hist.mastery_state == "mastered":
            was_mastered = True

    # State rules (§8.4 p.12-13)
    if was_mastered and not has_recent:
        state = "revalidate"
        interval_days, stage = 1, 0
    elif distinct_questions < 3 or sum_w < 2.0:
        state = "not_assessed"
        interval_days, stage = 1, 0
    elif mastery_score >= 85.0 and distinct_questions >= 5 and distinct_sessions >= 2 and has_recent:
        state = "mastered"
        interval_days, stage = 7, 2
    elif mastery_score < 70.0:
        state = "to_review"
        interval_days, stage = 1, 0
    else:
        state = "in_progress"
        interval_days, stage = 3, 1

    next_review_at = None if state == "not_assessed" else ref_now + timedelta(days=interval_days)

    return MasteryComputation(
        mastery_score=mastery_score,
        confidence_score=confidence_score,
        effective_evidence_weight=round(sum_w, 4),
        evidence_count=len(evidences),
        distinct_questions=distinct_questions,
        distinct_sessions=distinct_sessions,
        has_recent_evidence=has_recent,
        mastery_state=state,
        algorithm_version=ALGORITHM_VERSION,
        next_review_at=next_review_at,
        review_interval_days=interval_days,
        review_stage=stage,
    )


def select_remediation_target(
    objective_states: Dict[str, Tuple[str, float, float]],
    prerequisites_map: Dict[str, List[str]],
) -> Optional[Tuple[str, Optional[str]]]:
    """Select the highest-priority weak objective, climbing prerequisites if weak (§8.5).

    objective_states maps objective_id -> (mastery_state, mastery_score, confidence_score).
    Returns (target_objective_id, escalated_from_objective_id_or_None).
    """
    candidates = [
        (obj_id, state, score, conf)
        for obj_id, (state, score, conf) in objective_states.items()
        if state in ("to_review", "revalidate", "in_progress")
    ]
    if not candidates:
        return None

    priority_rank = {"to_review": 0, "revalidate": 1, "in_progress": 2}
    candidates.sort(key=lambda item: (priority_rank[item[1]], item[2], -item[3]))
    primary_id = candidates[0][0]

    # Walk prerequisites (cycle-safe) to find weakest unmastered prerequisite.
    visited: Set[str] = {primary_id}
    queue: List[str] = list(prerequisites_map.get(primary_id, []))
    weak_prereq: Optional[Tuple[str, float]] = None

    while queue:
        prereq_id = queue.pop(0)
        if prereq_id in visited:
            continue
        visited.add(prereq_id)
        st = objective_states.get(prereq_id)
        if st and st[0] in ("to_review", "revalidate", "not_assessed"):
            score = st[1] if st[0] != "not_assessed" else 0.0
            if weak_prereq is None or score < weak_prereq[1]:
                weak_prereq = (prereq_id, score)
        queue.extend(prerequisites_map.get(prereq_id, []))

    if weak_prereq:
        return weak_prereq[0], primary_id
    return primary_id, None


def validate_no_prerequisite_cycle(
    objective_id: str,
    prerequisite_id: str,
    existing_edges: Iterable[Tuple[str, str]],
) -> bool:
    """Return True if adding (objective_id -> prerequisite_id) keeps the DAG acyclic."""
    if objective_id == prerequisite_id:
        return False
    adj: Dict[str, List[str]] = {}
    for src, dst in existing_edges:
        adj.setdefault(src, []).append(dst)
    adj.setdefault(objective_id, []).append(prerequisite_id)

    # Check if objective_id is reachable from prerequisite_id
    visited: Set[str] = set()
    stack = [prerequisite_id]
    while stack:
        node = stack.pop()
        if node == objective_id:
            return False
        if node in visited:
            continue
        visited.add(node)
        stack.extend(adj.get(node, []))
    return True
