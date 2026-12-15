"""Rubric-based content judge.

The judge scores observable content only (structure, specificity, evidence,
clarity, etc.) and returns a verbatim transcript quote as evidence. The LLM
path validates the quote against the actual answer; a deterministic fallback
keeps the product usable without an API key.
"""
import json
import re
from typing import Any, Dict, List

from services.llm import LLMUnavailable, get_llm_client
from utils.logger import get_logger

logger = get_logger(__name__)

PROMPT_VERSION = "content-v1"

STAR_CUES = {
    "situation", "task", "action", "result", "first", "then", "next", "finally",
    "because", "outcome", "impact", "owned", "led", "built", "measured", "learned",
    "ran", "showed", "gave", "shipped", "cut", "started", "moved", "reduced",
    "created", "decided", "verified", "reviewed", "agreed", "delivered",
}
EVIDENCE_CUES = {
    "percent", "%", "hours", "days", "weeks", "months", "users", "customers",
    "revenue", "cost", "reduced", "increased", "improved", "faster", "saved",
    "shipped", "launched", "metric", "result", "outcome",
}
EMPATHY_CUES = {
    "understand", "appreciate", "hear", "perspective", "support", "help", "together",
    "thank", "fair", "I know", "I can see",
}
PERSUASION_CUES = {
    "because", "value", "benefit", "risk", "cost", "save", "faster", "better",
    "evidence", "proof", "compare", "trade-off", "roi", "return",
}
OBJECTION_CUES = {
    "agree", "fair point", "you're right", "understand", "concern", "however",
    "but", "address", "mitigate", "alternative", "option",
}
STRUCTURE_DIMENSIONS = {"structure"}
SPECIFICITY_DIMENSIONS = {"specificity", "evidence"}
EMPATHY_DIMENSIONS = {"empathy"}
PERSUASION_DIMENSIONS = {"persuasion", "objection_handling"}
CLARITY_DIMENSIONS = {"communication", "clarity", "conciseness"}


def _words(text: str) -> List[str]:
    return re.findall(r"[A-Za-z0-9%$€£'’-]+", text or "")


def _sentences(text: str) -> List[str]:
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    return [p.strip() for p in parts if p.strip()]


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def _evidence_quote(answer: str, cues: set) -> str:
    sentences = _sentences(answer)
    if not sentences:
        return (answer or "").strip()[:240]
    best = sentences[0]
    best_score = -1
    for sentence in sentences:
        low = sentence.lower()
        score = sum(1 for cue in cues if cue in low)
        score += 2 if re.search(r"\d", sentence) else 0
        score += min(len(sentence.split()), 25) / 25.0
        if score >= best_score:
            best, best_score = sentence, score
    return best[:400]


def _score_dimension(dimension: str, answer: str, question: str) -> Dict[str, Any]:
    words = _words(answer)
    low = answer.lower()
    count = len(words)
    sentences = _sentences(answer)
    numbers = len(re.findall(r"\b\d+(?:\.\d+)?%?\b", answer))
    star_hits = sum(1 for cue in STAR_CUES if cue in low)
    evidence_hits = sum(1 for cue in EVIDENCE_CUES if cue in low)
    empathy_hits = sum(1 for cue in EMPATHY_CUES if cue in low)
    persuasion_hits = sum(1 for cue in PERSUASION_CUES if cue in low)
    objection_hits = sum(1 for cue in OBJECTION_CUES if cue in low)

    if dimension in STRUCTURE_DIMENSIONS:
        score = 2
        if star_hits >= 1:
            score = 3
        if star_hits >= 3 and len(sentences) >= 3:
            score = 4
        if star_hits >= 5 and len(sentences) >= 4:
            score = 5
        if count < 25:
            score = min(score, 2)
        rationale = "Uses a clear situation → action → result arc." if score >= 4 else (
            "Some structure is present, but the situation/action/result arc could be clearer."
        )
    elif dimension in SPECIFICITY_DIMENSIONS:
        score = 2
        if numbers >= 1 or evidence_hits >= 1:
            score = 3
        if numbers >= 2 and evidence_hits >= 2:
            score = 4
        if numbers >= 3 and evidence_hits >= 3 and count >= 90:
            score = 5
        if count < 25:
            score = min(score, 2)
        rationale = "Backs the answer with concrete details and outcomes." if score >= 4 else (
            "Add a concrete example, number or outcome to make the claim verifiable."
        )
    elif dimension in EMPATHY_DIMENSIONS:
        score = 2
        if empathy_hits >= 1:
            score = 3
        if empathy_hits >= 2 and any(word in low for word in ("impact", "deadline", "support", "next step")):
            score = 4
        if empathy_hits >= 3 and "next" in low:
            score = 5
        rationale = "Acknowledges the other person's perspective before moving to action." if score >= 4 else (
            "The message could acknowledge the other person's perspective more explicitly."
        )
    elif dimension in PERSUASION_DIMENSIONS:
        score = 2
        if persuasion_hits >= 1:
            score = 3
        if persuasion_hits >= 2 and (numbers >= 1 or evidence_hits >= 1):
            score = 4
        if persuasion_hits >= 3 and objection_hits >= 1 and (numbers >= 2 or evidence_hits >= 2):
            score = 5
        rationale = "Connects features to a clear benefit and supports it with evidence." if score >= 4 else (
            "Move from description to the value, proof and trade-off."
        )
    else:  # communication, clarity, conciseness and any generic rubric dimension
        score = 3
        if 30 <= count <= 180 and len(sentences) <= 8:
            score = 4
        if 50 <= count <= 140 and 2 <= len(sentences) <= 6:
            score = 5
        if count < 15 or count > 240:
            score = 2
        rationale = "Clear and easy to follow." if score >= 4 else (
            "Tighten the answer: one main point, then supporting detail."
        )

    # Very short answers that do not engage the question lose a point.
    q_terms = {w.lower() for w in _words(question) if len(w) > 3}
    a_terms = {w.lower() for w in words if len(w) > 3}
    overlap = len(q_terms & a_terms) / max(len(q_terms), 1)
    if overlap < 0.03 and count < 20 and dimension in CLARITY_DIMENSIONS:
        score = max(1, score - 1)
        rationale += " Check that it directly answers the question."

    score = max(1, min(5, int(round(score))))
    return {
        "score": score,
        "evidence_quote": _evidence_quote(answer, STAR_CUES | EVIDENCE_CUES | EMPATHY_CUES | PERSUASION_CUES),
        "rationale": rationale,
    }


def _fallback_scores(persona: Dict[str, Any], question: str, answer: str) -> List[Dict[str, Any]]:
    out = []
    for dimension in persona.get("rubric", []):
        result = _score_dimension(dimension["key"], answer, question)
        out.append({
            "dimension": dimension["key"],
            "dimension_label": dimension["label"],
            "score": result["score"],
            "evidence_quote": result["evidence_quote"],
            "rationale": result["rationale"],
            "model": "rule-fallback",
            "prompt_version": PROMPT_VERSION,
        })
    return out


def score_answer(
    persona: Dict[str, Any],
    question: str,
    answer: str,
    turn_index: int = 0,
) -> List[Dict[str, Any]]:
    """Return one score record per rubric dimension."""
    rubric = persona.get("rubric", [])
    if not answer.strip():
        return [
            {
                "dimension": d["key"],
                "dimension_label": d["label"],
                "score": 1,
                "evidence_quote": "",
                "rationale": "No answer was captured for this turn.",
                "model": "rule-fallback",
                "prompt_version": PROMPT_VERSION,
            }
            for d in rubric
        ]

    llm = get_llm_client()
    if not llm.available:
        return _fallback_scores(persona, question, answer)

    dimension_lines = "\n".join(
        f"- {d['key']} ({d['label']}): {d['description']}" for d in rubric
    )
    system = """You are a strict but fair workplace-communication assessor.
Score only the observable content of the user's answer. Never score or mention
the user's emotions, personality, confidence, mental health or trustworthiness.
Return JSON only, with this shape:
{"scores":[{"dimension":"rubric key","score":1-5,"evidence_quote":"verbatim quote from the answer","rationale":"one sentence"}]}
Scores are integers from 1 (absent/weak) to 5 (excellent). The evidence quote MUST be copied exactly
from the answer and must support the score. Do not invent facts.
"""
    user = f"""Persona: {persona['name']} — {persona['role']}
Persona goal: {persona['goal']}
Question asked: {question}
Turn number: {turn_index + 1}
User answer:
\"\"\"{answer[:5000]}\"\"\"

Rubric dimensions:
{dimension_lines}

Score every dimension. Return JSON only."""
    try:
        data = llm.complete_json(system, user, temperature=0.1, max_tokens=1600)
        raw_scores = data.get("scores")
        if not isinstance(raw_scores, list):
            raise ValueError("Missing scores array")
        by_dimension = {
            str(item.get("dimension")): item
            for item in raw_scores
            if isinstance(item, dict)
        }
        out = []
        fallback = {s["dimension"]: s for s in _fallback_scores(persona, question, answer)}
        for dimension in rubric:
            item = by_dimension.get(dimension["key"])
            if not item:
                out.append(fallback[dimension["key"]])
                continue
            try:
                score = int(round(float(item.get("score", 1))))
            except (TypeError, ValueError):
                score = 1
            score = max(1, min(5, score))
            quote = str(item.get("evidence_quote") or "").strip()
            if not quote or _normalise(quote) not in _normalise(answer):
                quote = fallback[dimension["key"]]["evidence_quote"]
            rationale = str(item.get("rationale") or fallback[dimension["key"]]["rationale"])[:500]
            out.append({
                "dimension": dimension["key"],
                "dimension_label": dimension["label"],
                "score": score,
                "evidence_quote": quote[:400],
                "rationale": rationale,
                "model": llm.model_label(),
                "prompt_version": PROMPT_VERSION,
            })
        return out
    except (LLMUnavailable, ValueError, Exception) as exc:
        logger.warning(f"Content judge fell back to rules: {exc}")
        return _fallback_scores(persona, question, answer)


def aggregate_content_scores(scores: List[Any]) -> Dict[str, Any]:
    """Aggregate ORM ContentScore rows into a session-level content summary."""
    dims: Dict[str, Dict[str, Any]] = {}
    for score in scores:
        key = score.dimension
        entry = dims.setdefault(key, {
            "key": key,
            "label": score.dimension_label,
            "scores": [],
        })
        entry["scores"].append(float(score.score))
    out = {}
    for key, entry in dims.items():
        values = entry["scores"]
        out[key] = {
            "key": key,
            "label": entry["label"],
            "average": round(sum(values) / len(values), 2),
            "count": len(values),
            "best": round(max(values), 1),
        }
    averages = [v["average"] for v in out.values()]
    return {
        "dimensions": out,
        "overall_average": round(sum(averages) / len(averages), 2) if averages else 0.0,
    }
