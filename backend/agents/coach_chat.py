"""Grounded coach chat over a completed roleplay/session."""
import json
import re
from typing import Any, Dict, List, Optional

from services.llm import LLMUnavailable, get_llm_client
from utils.logger import get_logger

logger = get_logger(__name__)


def _fmt(seconds: float) -> str:
    s = max(0, int(seconds))
    return f"{s // 60}:{s % 60:02d}"


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def _turn_quote(turn: Any, start: float, end: float) -> str:
    transcript = (getattr(turn, "transcript", "") or getattr(turn, "text", "") or "").strip()
    if not transcript:
        return ""
    words = getattr(turn, "words_json", None) or []
    if words:
        selected = []
        for word in words:
            w_start = float(word.get("start", 0) or 0)
            if start <= w_start <= end:
                selected.append(word.get("word", ""))
        if selected:
            return " ".join(selected).strip()[:400]
    # Fall back to the first sentence of the turn.
    sentences = re.split(r"(?<=[.!?])\s+", transcript)
    return (sentences[0] if sentences else transcript)[:400]


def _citation(turn: Any, start: Optional[float] = None, end: Optional[float] = None) -> Optional[Dict[str, Any]]:
    transcript = (getattr(turn, "transcript", "") or getattr(turn, "text", "") or "").strip()
    if not transcript:
        return None
    turn_start = float(getattr(turn, "start_seconds", 0) or 0)
    duration = float(getattr(turn, "duration_seconds", 0) or 0)
    abs_start = turn_start if start is None else max(turn_start, min(start, turn_start + max(duration, 1)))
    abs_end = (turn_start + duration) if end is None else min(turn_start + max(duration, 1), max(abs_start + 1, end))
    quote = _turn_quote(turn, abs_start, abs_end)
    if not quote:
        quote = transcript[:400]
    return {
        "turn_index": int(getattr(turn, "turn_index", 0)),
        "start": round(abs_start, 1),
        "end": round(max(abs_end, abs_start + 1), 1),
        "quote": quote,
    }


def _find_timestamp(message: str) -> Optional[float]:
    match = re.search(r"\b(\d{1,2}):(\d{2})\b", message)
    if match:
        return int(match.group(1)) * 60 + int(match.group(2))
    match = re.search(r"\b(\d{1,3})\s*(?:s|sec|seconds)\b", message, re.I)
    if match:
        return float(match.group(1))
    return None


def _turns_by_time(turns: List[Any], at: float) -> Optional[Any]:
    for turn in turns:
        if getattr(turn, "role", "") != "user":
            continue
        start = float(getattr(turn, "start_seconds", 0) or 0)
        end = start + float(getattr(turn, "duration_seconds", 0) or 0)
        if start <= at <= max(end, start + 1):
            return turn
    return None


def _best_turn_for_keyword(turns: List[Any], keyword: str) -> Optional[Any]:
    candidates = [t for t in turns if getattr(t, "role", "") == "user" and (t.transcript or t.text)]
    if not candidates:
        return None
    for turn in candidates:
        if keyword in (turn.transcript or turn.text or "").lower():
            return turn
    return candidates[-1]


def _metric_for_turn(turn: Any, key: str) -> Optional[float]:
    metrics = getattr(turn, "metrics_json", None) or {}
    value = metrics.get(key)
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _fallback_answer(
    message: str,
    turns: List[Any],
    content_scores: List[Any],
    analysis: Dict[str, Any],
    timeline_items: List[Any],
    progress: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    low = message.lower()
    timestamp = _find_timestamp(message)
    user_turns = [t for t in turns if getattr(t, "role", "") == "user"]

    # Cross-session memory: recurring weaknesses / strengths across past sessions.
    if any(phrase in low for phrase in (
        "recurring", "across sessions", "across my sessions", "pattern",
        "keeps coming", "keep coming", "always", "over time", "past sessions",
        "consistently", "history",
    )):
        recurring = (progress or {}).get("recurring_gaps") or []
        strengths = (progress or {}).get("strengths") or []
        overall = (progress or {}).get("overall") or {}
        if recurring:
            top = recurring[0]
            answer = (
                f"Across your recent sessions, the weakness that keeps recurring is {top.get('label')} "
                f"(flagged in {top.get('count')} of your last {top.get('sessions_considered')} analysed sessions, "
                f"latest score {round(float(top.get('latest_score', 0)))}/100). "
            )
            if top.get("fix"):
                answer += f"Recurring adjustment: {top['fix']} "
            if top.get("drill"):
                answer += f"Drill to repeat: {top['drill']} "
            if strengths:
                answer += f"Your most consistent strength is {strengths[0].get('label')}."
            # Cite the latest answer so the claim stays traceable to the transcript.
            citation = _citation(user_turns[-1])
            return {
                "answer": answer.strip(),
                "citations": [citation] if citation else [],
                "model": "rule-fallback",
            }
        if overall.get("latest") is not None and len(user_turns) > 0:
            citation = _citation(user_turns[-1])
            return {
                "answer": (
                    f"Not enough analysed sessions yet to identify a recurring cross-session gap. "
                    f"Latest overall delivery score is {overall.get('latest')}/100."
                ),
                "citations": [citation] if citation else [],
                "model": "rule-fallback",
            }

    if not user_turns:
        return {
            "answer": "There are no answers in this session yet, so I can't ground feedback in the transcript.",
            "citations": [],
            "model": "rule-fallback",
        }

    if timestamp is not None:
        turn = _turns_by_time(user_turns, timestamp) or user_turns[-1]
        citation = _citation(turn)
        wpm = _metric_for_turn(turn, "average_wpm")
        fillers = _metric_for_turn(turn, "filler_words_count")
        pause = next(
            (
                item for item in timeline_items
                if getattr(item, "category", "") == "pause"
                and float(getattr(item, "start_seconds", 0)) <= timestamp <= float(getattr(item, "end_seconds", 0)) + 5
            ),
            None,
        )
        parts = [f"At {_fmt(timestamp)} the transcript shows: “{citation['quote'] if citation else turn.transcript[:160]}”."]
        if wpm is not None and wpm >= 0:
            parts.append(f"Your measured pace in that turn was {wpm:.0f} WPM (target 120–160).")
        if fillers is not None and fillers >= 0:
            parts.append(f"That turn contained {fillers:.0f} filler word(s).")
        if pause is not None:
            parts.append(f"A pause from {_fmt(pause.start_seconds)} to {_fmt(pause.end_seconds)} was detected.")
        parts.append("The likely adjustment is to slow the transition and insert a deliberate pause rather than speeding up to fill silence.")
        return {
            "answer": " ".join(parts),
            "citations": [citation] if citation else [],
            "model": "rule-fallback",
        }

    # Content rubric questions
    dimension_keywords = {
        "structure": "structure",
        "star": "structure",
        "specific": "specificity",
        "evidence": "evidence",
        "persuasion": "persuasion",
        "persuasive": "persuasion",
        "empathy": "empathy",
        "clarity": "clarity",
        "clear": "clarity",
        "concise": "conciseness",
    }
    dimension = next((v for k, v in dimension_keywords.items() if k in low), None)
    if dimension:
        matching = [s for s in content_scores if getattr(s, "dimension", "") == dimension]
        if matching:
            best = max(matching, key=lambda s: getattr(s, "score", 0))
            turn = next(
                (t for t in user_turns if getattr(t, "id", None) == getattr(best, "turn_id", None)),
                user_turns[-1],
            )
            citation = _citation(turn)
            return {
                "answer": (
                    f"Your {getattr(best, 'dimension_label', dimension)} score was "
                    f"{getattr(best, 'score', 0):.0f}/5. The judge highlighted: “{best.evidence_quote}”. "
                    f"{best.rationale or ''} To improve, add one concrete example and state the result explicitly."
                ),
                "citations": [citation] if citation else [],
                "model": "rule-fallback",
            }

    # Delivery metrics questions
    if any(word in low for word in ("pace", "wpm", "fast", "slow", "speed")):
        scored = [(t, _metric_for_turn(t, "average_wpm")) for t in user_turns]
        scored = [(t, v) for t, v in scored if v is not None and v >= 0]
        if scored:
            turn, value = max(scored, key=lambda item: item[1])
            citation = _citation(turn)
            return {
                "answer": (
                    f"Your fastest measured turn was {value:.0f} WPM. Do not chase a single number — "
                    f"aim for 120–160 WPM and keep transitions deliberate. The transcript shows: "
                    f"“{citation['quote'] if citation else ''}”. Insert a one-second pause before your next point."
                ),
                "citations": [citation] if citation else [],
                "model": "rule-fallback",
            }

    if any(word in low for word in ("filler", "um", "uh", "like")):
        scored = [(t, _metric_for_turn(t, "filler_words_count")) for t in user_turns]
        scored = [(t, v) for t, v in scored if v is not None and v >= 0]
        if scored:
            turn, value = max(scored, key=lambda item: item[1])
            citation = _citation(turn)
            return {
                "answer": (
                    f"You used {value:.0f} filler words in your most affected turn. Replace the filler with a silent pause; "
                    f"the transcript segment is: “{citation['quote'] if citation else ''}”. Practise that sentence with a one-second pause where the filler occurred."
                ),
                "citations": [citation] if citation else [],
                "model": "rule-fallback",
            }

    if any(word in low for word in ("eye", "posture", "presence", "camera")):
        gap = next((g for g in analysis.get("gaps", []) if g["metric"] in ("eye_contact_percentage", "posture_score", "head_stability_score", "fidget_score")), None)
        if gap:
            return {
                "answer": f"{gap['label']} scored {gap.get('score') or 0:.0f}/100: {gap['insight']} {gap.get('fix') or ''}",
                "citations": [],
                "model": "rule-fallback",
            }

    # General grounded summary: best evidence from content scores or latest answer.
    latest = user_turns[-1]
    citation = _citation(latest)
    score = content_scores[-1] if content_scores else None
    answer = f"The final answer in the transcript is: “{citation['quote'] if citation else ''}”."
    if score is not None:
        answer += f" The last rubric score was {score.dimension_label} {score.score:.0f}/5. {score.rationale or ''}"
    answer += " Ask about a specific timestamp or rubric dimension for a more targeted answer."
    return {
        "answer": answer,
        "citations": [citation] if citation else [],
        "model": "rule-fallback",
    }


def answer_question(
    session: Any,
    turns: List[Any],
    content_scores: List[Any],
    analysis: Dict[str, Any],
    timeline_items: List[Any],
    message: str,
    chat_history: List[Any],
    progress: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    llm = get_llm_client()
    if not llm.available:
        return _fallback_answer(message, turns, content_scores, analysis, timeline_items, progress)

    context_turns = []
    for t in turns:
        context_turns.append({
            "turn_index": getattr(t, "turn_index", 0),
            "role": getattr(t, "role", ""),
            "start": getattr(t, "start_seconds", 0),
            "end": float(getattr(t, "start_seconds", 0) or 0) + float(getattr(t, "duration_seconds", 0) or 0),
            "text": (getattr(t, "text", "") or "")[:1500],
            "transcript": (getattr(t, "transcript", "") or "")[:1500],
            "metrics": getattr(t, "metrics_json", None) or {},
        })
    context = {
        "metrics": {
            "eye_contact_percentage": getattr(session.metrics, "eye_contact_percentage", None) if session.metrics else None,
            "posture_score": getattr(session.metrics, "posture_score", None) if session.metrics else None,
            "average_wpm": getattr(session.metrics, "average_wpm", None) if session.metrics else None,
            "filler_words_count": getattr(session.metrics, "filler_words_count", None) if session.metrics else None,
            "pauses_count": getattr(session.metrics, "pauses_count", None) if session.metrics else None,
        },
        "analysis_summary": analysis.get("summary"),
        "delivery_gaps": [
            {"label": g["label"], "score": g.get("score"), "insight": g.get("insight"), "fix": g.get("fix")}
            for g in analysis.get("gaps", []) if g.get("score") is not None
        ],
        "content_scores": [
            {
                "dimension": s.dimension,
                "label": s.dimension_label,
                "score": s.score,
                "evidence": s.evidence_quote,
                "rationale": s.rationale,
                "turn_index": next((t.turn_index for t in turns if t.id == s.turn_id), None),
            }
            for s in content_scores
        ],
        "timeline": [
            {
                "start": t.start_seconds,
                "end": t.end_seconds,
                "observation": t.observation,
                "category": t.category,
            }
            for t in timeline_items[:40]
        ],
        "turns": context_turns,
        "chat_history": [
            {"role": m.role, "content": m.content[:800]}
            for m in chat_history[-8:]
        ],
        "cross_session_memory": {
            "summary": (progress or {}).get("summary"),
            "overall": (progress or {}).get("overall"),
            "recurring_gaps": (progress or {}).get("recurring_gaps", [])[:5],
            "consistent_strengths": (progress or {}).get("strengths", [])[:5],
        },
    }
    system = """You are PresentIQ Coach, a grounded communication coach.
Answer ONLY from the supplied session data. Cite the turns you rely on.
Never claim the user's emotions, personality, confidence or mental state.
Use cross_session_memory when the question is about recurring weaknesses, patterns or progress across sessions.
Never invent timestamps, quotes or scores. If the data does not answer the question,
say what is missing instead of guessing.
Return JSON only:
{"answer":"...","citations":[{"turn_index":1,"start":42.0,"end":51.0,"quote":"verbatim text from that turn"}]}
Quotes must be copied exactly from the turn transcript. Include at least one citation if evidence exists.
"""
    user = f"""Session data:
{json.dumps(context, ensure_ascii=False)}

User question: {message}
Return JSON only."""
    try:
        data = llm.complete_json(system, user, temperature=0.2, max_tokens=900)
        answer = str(data.get("answer") or "").strip()
        raw_citations = data.get("citations") or []
        by_index = {int(getattr(t, "turn_index", 0)): t for t in turns}
        valid = []
        for citation in raw_citations:
            if not isinstance(citation, dict):
                continue
            try:
                turn = by_index[int(citation.get("turn_index"))]
            except (KeyError, TypeError, ValueError):
                continue
            quote = str(citation.get("quote") or "").strip()
            transcript = (turn.transcript or turn.text or "")
            if not quote or _normalise(quote) not in _normalise(transcript):
                continue
            turn_start = float(turn.start_seconds or 0)
            turn_end = turn_start + max(float(turn.duration_seconds or 0), 1.0)
            start = float(citation.get("start", turn_start) or turn_start)
            end = float(citation.get("end", start + max(turn_end - turn_start, 1.0)) or start + 1)
            # Reject timestamps outside the turn; clamp small drift to its bounds.
            if start < turn_start - 1 or start > turn_end + 1:
                continue
            start = max(turn_start, min(start, turn_end - 1))
            end = max(start + 1, min(end, turn_end))
            valid.append({
                "turn_index": turn.turn_index,
                "start": round(start, 1),
                "end": round(end, 1),
                "quote": quote[:400],
            })
        if answer and valid:
            return {"answer": answer[:3000], "citations": valid, "model": llm.model_label()}
        logger.warning("Coach chat returned no verifiable citations; using grounded fallback.")
    except (LLMUnavailable, Exception) as exc:
        logger.warning(f"Coach chat fell back to rules: {exc}")

    return _fallback_answer(message, turns, content_scores, analysis, timeline_items, progress)
