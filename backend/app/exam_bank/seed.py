"""Idempotent starter Exam Bank seeder (BEPC, Probatoire, Baccalauréat, Concours)."""

from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

from app.core.db import db_transaction

_CONCOURS_POLICY: Dict[str, float] = {"correct": 1.0, "wrong": -0.25, "blank": 0.0}
_APC_POLICY: Dict[str, float] = {
    "pertinence": 5.0,
    "correction": 5.0,
    "coherence": 5.0,
    "perfectionnement": 5.0,
}


def _paper_uuid(slug: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"wise.exam_bank.paper.{slug}"))


def _question_uuid(paper_slug: str, question_code: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"wise.exam_bank.question.{paper_slug}.{question_code}"))


STARTER_EXAM_PAPERS: List[Dict[str, Any]] = [
    {
        "slug": "bac-d-svt-2024",
        "title": "Baccalauréat D — SVT (Méiose, Génétique & Immunologie)",
        "exam_type": "bac",
        "series": "D",
        "subject": "SVT",
        "education_level": "Terminale",
        "exam_year": 2024,
        "duration_minutes": 60,
        "exam_mode": "concours",
        "scoring_policy": _CONCOURS_POLICY,
        "instructions_md": (
            "Épreuve chronométrée de SVT (Série D). Répondez aux 4 questions à choix unique. "
            "Barème officiel Concours : +1 pt par bonne réponse, -0,25 pt par erreur, 0 pt si blanc."
        ),
        "questions": [
            {
                "question_order": 1,
                "question_code": "q1",
                "question_type": "single_choice",
                "prompt_md": (
                    "Au cours de la méiose, à quel stade se produit le brassage intrachromosomique "
                    "(crossing-over) entre chromatides de chromosomes homologues ?"
                ),
                "choices": [
                    {"key": "A", "label": "Prophase I"},
                    {"key": "B", "label": "Métaphase II"},
                    {"key": "C", "label": "Anaphase I"},
                    {"key": "D", "label": "Télophase II"},
                ],
                "correct_answer": "A",
                "explanation_md": (
                    "Le crossing-over (enjambement) intervient en prophase I (pachytène), lorsque les "
                    "chromosomes homologues s'apparient en bivalents et échangent des segments."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 2,
                "question_code": "q2",
                "question_type": "single_choice",
                "prompt_md": (
                    "Dans un croisement dihybride entre deux doubles hétérozygotes (AaBb × AaBb) à gènes "
                    "indépendants et dominance complète, quelle est la proportion phénotypique attendue en F2 ?"
                ),
                "choices": [
                    {"key": "A", "label": "3 : 1"},
                    {"key": "B", "label": "9 : 3 : 3 : 1"},
                    {"key": "C", "label": "1 : 1 : 1 : 1"},
                    {"key": "D", "label": "1 : 2 : 1"},
                ],
                "correct_answer": "B",
                "explanation_md": (
                    "La 3e loi de Mendel (disjonction indépendante de deux couples d'allèles) produit "
                    "les proportions phénotypiques caractéristiques 9/16, 3/16, 3/16 et 1/16."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 3,
                "question_code": "q3",
                "question_type": "single_choice",
                "prompt_md": (
                    "Quel type de cellule immunitaire constitue la cible principale du VIH en raison de "
                    "la présence du récepteur membranaire CD4 ?"
                ),
                "choices": [
                    {"key": "A", "label": "Les granulocytes neutrophiles"},
                    {"key": "B", "label": "Les lymphocytes B mémoire"},
                    {"key": "C", "label": "Les lymphocytes T auxiliaires (LT4)"},
                    {"key": "D", "label": "Les hématies (globules rouges)"},
                ],
                "correct_answer": "C",
                "explanation_md": (
                    "La protéine gp120 du VIH reconnaît spécifiquement le récepteur CD4 exprimé à la "
                    "surface des lymphocytes T4 (auxiliaires), pivots des réponses adaptatives."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 4,
                "question_code": "q4",
                "question_type": "single_choice",
                "prompt_md": (
                    "Quelle enzyme virale catalyse la synthèse d'un ADN complémentaire (ADNc) à partir "
                    "du génome à ARN chez un rétrovirus ?"
                ),
                "choices": [
                    {"key": "A", "label": "L'ADN polymérase III"},
                    {"key": "B", "label": "L'ARN polymérase ADN-dépendante"},
                    {"key": "C", "label": "L'hélicase"},
                    {"key": "D", "label": "La transcriptase inverse"},
                ],
                "correct_answer": "D",
                "explanation_md": (
                    "La transcriptase inverse (rétrotranscriptase) convertit l'ARN viral simple brin en "
                    "ADN double brin avant son intégration dans le génome de la cellule hôte."
                ),
                "max_points": 1.0,
            },
        ],
    },
    {
        "slug": "bac-cd-physique-chimie-2024",
        "title": "Baccalauréat C/D — Physique-Chimie (Titrage & Cinématique)",
        "exam_type": "bac",
        "series": "C/D",
        "subject": "Physique-Chimie",
        "education_level": "Terminale",
        "exam_year": 2024,
        "duration_minutes": 60,
        "exam_mode": "concours",
        "scoring_policy": _CONCOURS_POLICY,
        "instructions_md": (
            "Épreuve chronométrée de Physique-Chimie (Séries C/D). 4 QCM sur les dosages "
            "acido-basiques et la cinématique du point (+1 / -0,25 / 0)."
        ),
        "questions": [
            {
                "question_order": 1,
                "question_code": "q1",
                "question_type": "single_choice",
                "prompt_md": (
                    "On titre Va = 20,0 mL d'acide chlorhydrique (HCl) de concentration Ca par une solution "
                    "de soude (NaOH) de concentration Cb = 0,10 mol/L. L'équivalence est obtenue pour "
                    "VbE = 15,0 mL. Quelle est la concentration Ca ?"
                ),
                "choices": [
                    {"key": "A", "label": "0,075 mol/L"},
                    {"key": "B", "label": "0,133 mol/L"},
                    {"key": "C", "label": "0,150 mol/L"},
                    {"key": "D", "label": "0,050 mol/L"},
                ],
                "correct_answer": "A",
                "explanation_md": (
                    "À l'équivalence d'un titrage monoacide fort / monobase forte, Ca·Va = Cb·VbE, "
                    "soit Ca = (0,10 × 15,0) / 20,0 = 0,075 mol/L."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 2,
                "question_code": "q2",
                "question_type": "single_choice",
                "prompt_md": (
                    "Lors du titrage d'un acide faible AH par une base forte, quelle relation vérifie le pH "
                    "du mélange à la demi-équivalence (Vb = VbE / 2) ?"
                ),
                "choices": [
                    {"key": "A", "label": "pH = 7,0"},
                    {"key": "B", "label": "pH = pKa"},
                    {"key": "C", "label": "pH = 0,5 × pKa"},
                    {"key": "D", "label": "pH = 14 - pKa"},
                ],
                "correct_answer": "B",
                "explanation_md": (
                    "À la demi-équivalence, [AH] = [A⁻], donc d'après la relation d'Henderson-Hasselbalch : "
                    "pH = pKa + log([A⁻]/[AH]) = pKa."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 3,
                "question_code": "q3",
                "question_type": "single_choice",
                "prompt_md": (
                    "Un mobile démarre du repos (v0 = 0) en mouvement rectiligne avec une accélération "
                    "constante a = 2,0 m/s². Quelle distance parcourt-il durant les 4,0 premières secondes ?"
                ),
                "choices": [
                    {"key": "A", "label": "8,0 m"},
                    {"key": "B", "label": "12,0 m"},
                    {"key": "C", "label": "16,0 m"},
                    {"key": "D", "label": "32,0 m"},
                ],
                "correct_answer": "C",
                "explanation_md": (
                    "La loi horaire pour un mouvement uniformément accéléré sans vitesse initiale est "
                    "x(t) = 1/2 · a · t² = 0,5 × 2,0 × 4,0² = 16,0 m."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 4,
                "question_code": "q4",
                "question_type": "single_choice",
                "prompt_md": (
                    "Un point matériel décrit un cercle de rayon R = 0,50 m à vitesse angulaire constante "
                    "ω = 4,0 rad/s. Quelle est la norme de son accélération centripète ?"
                ),
                "choices": [
                    {"key": "A", "label": "2,0 m/s²"},
                    {"key": "B", "label": "4,0 m/s²"},
                    {"key": "C", "label": "16,0 m/s²"},
                    {"key": "D", "label": "8,0 m/s²"},
                ],
                "correct_answer": "D",
                "explanation_md": (
                    "En mouvement circulaire uniforme, l'accélération normale (centripète) vaut "
                    "an = R · ω² = 0,50 × 4,0² = 8,0 m/s²."
                ),
                "max_points": 1.0,
            },
        ],
    },
    {
        "slug": "concours-polytechnique-maths-2025",
        "title": "Concours Polytechnique — Mathématiques (Analyse & Algèbre)",
        "exam_type": "concours",
        "series": "S/C",
        "subject": "Mathématiques",
        "education_level": "Terminale",
        "exam_year": 2025,
        "duration_minutes": 90,
        "exam_mode": "concours",
        "scoring_policy": _CONCOURS_POLICY,
        "instructions_md": (
            "Épreuve sélective d'entrée en École Polytechnique (Analyse réelle et Algèbre linéaire). "
            "Calculatrice non autorisée. Barème : +1 / -0,25 / 0."
        ),
        "questions": [
            {
                "question_order": 1,
                "question_code": "q1",
                "question_type": "single_choice",
                "prompt_md": "Quelle est la valeur de lim_{x → 0} (e^{2x} - 1 - 2x) / x² ?",
                "choices": [
                    {"key": "A", "label": "1"},
                    {"key": "B", "label": "2"},
                    {"key": "C", "label": "0"},
                    {"key": "D", "label": "4"},
                ],
                "correct_answer": "B",
                "explanation_md": (
                    "Par développement limité à l'ordre 2, e^{2x} = 1 + 2x + 2x² + o(x²), "
                    "donc (e^{2x} - 1 - 2x) / x² → 2 lorsque x → 0."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 2,
                "question_code": "q2",
                "question_type": "single_choice",
                "prompt_md": "Que vaut l'intégrale définie I = ∫_0^1 x · e^{x²} dx ?",
                "choices": [
                    {"key": "A", "label": "(e - 1) / 2"},
                    {"key": "B", "label": "e - 1"},
                    {"key": "C", "label": "e / 2"},
                    {"key": "D", "label": "2(e - 1)"},
                ],
                "correct_answer": "A",
                "explanation_md": (
                    "Une primitive de x·e^{x²} est (1/2)·e^{x²}. En évaluant entre 0 et 1, on obtient "
                    "(1/2)(e¹ - e⁰) = (e - 1) / 2."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 3,
                "question_code": "q3",
                "question_type": "single_choice",
                "prompt_md": "Soit la matrice symétrique A = [[2, 1], [1, 2]]. Quelles sont ses valeurs propres ?",
                "choices": [
                    {"key": "A", "label": "-1 et 3"},
                    {"key": "B", "label": "0 et 4"},
                    {"key": "C", "label": "1 et 3"},
                    {"key": "D", "label": "2 (racine double)"},
                ],
                "correct_answer": "C",
                "explanation_md": (
                    "Le polynôme caractéristique det(A - λI) = (2 - λ)² - 1 = (1 - λ)(3 - λ) "
                    "s'annule pour λ = 1 et λ = 3."
                ),
                "max_points": 1.0,
            },
            {
                "question_order": 4,
                "question_code": "q4",
                "question_type": "single_choice",
                "prompt_md": "Quel est le module du nombre complexe z = (1 + i)^4 / (1 - i)^2 ?",
                "choices": [
                    {"key": "A", "label": "1"},
                    {"key": "B", "label": "4"},
                    {"key": "C", "label": "2√2"},
                    {"key": "D", "label": "2"},
                ],
                "correct_answer": "D",
                "explanation_md": (
                    "On a |1 + i| = |1 - i| = √2, d'où |z| = (√2)^4 / (√2)^2 = 4 / 2 = 2."
                ),
                "max_points": 1.0,
            },
        ],
    },
    {
        "slug": "probatoire-d-apc-svt-2024",
        "title": "Probatoire D — Épreuve APC SVT & Raisonnement scientifique",
        "exam_type": "probatoire",
        "series": "D",
        "subject": "SVT",
        "education_level": "Première",
        "exam_year": 2024,
        "duration_minutes": 120,
        "exam_mode": "apc",
        "scoring_policy": _APC_POLICY,
        "instructions_md": (
            "Épreuve rédigée selon l'Approche Par Compétences (APC). Téléversez votre copie manuscrite "
            "(1 à 8 pages) et complétez l'auto-évaluation indicative sur les 4 critères officiels."
        ),
        "questions": [
            {
                "question_order": 1,
                "question_code": "q1",
                "question_type": "open_apc",
                "prompt_md": (
                    "Critère APC — Pertinence & Correction scientifique : Un patient présente une glycémie à jeun "
                    "de 2,1 g/L associée à une fatigue chronique. À partir de la régulation hormonale (insuline, "
                    "glucagon, glycogénogenèse), identifiez le trouble probable et formulez deux hypothèses "
                    "physiopathologiques argumentées."
                ),
                "choices": [],
                "correct_answer": (
                    "Grille APC (Pertinence 5 pts + Correction 5 pts) : identification d'un déficit de "
                    "sécrétion ou d'action de l'insuline (diabète), mobilisation exacte des organes effecteurs "
                    "(foie, muscles, tissu adipeux) et de la glycogénogenèse."
                ),
                "explanation_md": (
                    "Toute copie APC reste indicative et nécessite la validation pédagogique d'un enseignant."
                ),
                "max_points": 10.0,
            },
            {
                "question_order": 2,
                "question_code": "q2",
                "question_type": "open_apc",
                "prompt_md": (
                    "Critère APC — Cohérence & Perfectionnement : Proposez un protocole expérimental comparatif "
                    "(lot témoin et lot expérimental) vérifiant l'action hypoglycémiante d'un extrait pancréatique, "
                    "puis rédigez une conclusion rigoureuse et structurée."
                ),
                "choices": [],
                "correct_answer": (
                    "Grille APC (Cohérence 5 pts + Perfectionnement 5 pts) : protocole contrôlé avec lot "
                    "témoin, suivi chronologique de la glycémie, déduction logique et rédaction soignée."
                ),
                "explanation_md": (
                    "Évaluation structurée sur les critères Cohérence et Perfectionnement de la grille APC."
                ),
                "max_points": 10.0,
            },
        ],
    },
]


def ensure_starter_exam_bank_seeded() -> int:
    """Idempotently seed the 4 starter francophone official exam papers under app_worker.

    Returns the number of newly inserted papers (0 if exam_bank_papers already contains rows).
    """
    inserted_count = 0
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM exam_bank_papers")
            cnt_row = cur.fetchone()
            if cnt_row and int(cnt_row["cnt"]) > 0:
                return 0

            for paper in STARTER_EXAM_PAPERS:
                paper_id = _paper_uuid(paper["slug"])
                cur.execute(
                    """
                    INSERT INTO exam_bank_papers (
                        id, organization_id, course_id, created_by,
                        title, exam_type, series, subject, education_level,
                        exam_year, duration_minutes, exam_mode,
                        scoring_policy_json, instructions_md, visibility
                    )
                    VALUES (
                        %s::uuid, NULL, NULL, NULL,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s,
                        %s::jsonb, %s, 'public'
                    )
                    ON CONFLICT (id) DO NOTHING
                    RETURNING id
                    """,
                    (
                        paper_id,
                        paper["title"],
                        paper["exam_type"],
                        paper["series"],
                        paper["subject"],
                        paper["education_level"],
                        paper["exam_year"],
                        paper["duration_minutes"],
                        paper["exam_mode"],
                        json.dumps(paper["scoring_policy"]),
                        paper["instructions_md"],
                    ),
                )
                created_paper = cur.fetchone()
                if created_paper:
                    inserted_count += 1

                for q in paper["questions"]:
                    q_id = _question_uuid(paper["slug"], q["question_code"])
                    cur.execute(
                        """
                        INSERT INTO exam_bank_questions (
                            id, paper_id, question_order, question_code,
                            prompt_md, question_type, choices_json,
                            correct_answer, explanation_md, max_points
                        )
                        VALUES (
                            %s::uuid, %s::uuid, %s, %s,
                            %s, %s, %s::jsonb,
                            %s, %s, %s
                        )
                        ON CONFLICT (paper_id, question_code) DO NOTHING
                        """,
                        (
                            q_id,
                            paper_id,
                            q["question_order"],
                            q["question_code"],
                            q["prompt_md"],
                            q["question_type"],
                            json.dumps(q["choices"]),
                            q["correct_answer"],
                            q["explanation_md"],
                            q["max_points"],
                        ),
                    )
    return inserted_count
