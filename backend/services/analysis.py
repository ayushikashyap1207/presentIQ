"""Explainable gap analysis and longitudinal progress analytics for PresentIQ.

Every score in this module is derived from measurable, observable signals. The
analyzer intentionally avoids claims about personality, emotion or confidence.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional


SEVERITY_ORDER = {"high": 3, "medium": 2, "low": 1, "none": 0}


def _clamp(value: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, value))


def _value_of(obj: Any, key: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


METRIC_SPECS: List[Dict[str, Any]] = [
    {
        "key": "eye_contact_percentage",
        "label": "Eye contact",
        "category": "presence",
        "unit": "%",
        "weight": 0.18,
        "target": "≥ 70% of the time",
        "target_short": "70%",
        "ideal_min": 70.0,
        "ideal_max": 100.0,
        "hard_min": 35.0,
        "hard_max": 105.0,
        "higher_is_better": True,
        "fix": "Return your gaze to the lens whenever you start a new sentence or key point.",
        "drill": "Lens Focus: place a coloured sticker beside your camera and aim every sentence opener at it for 2 minutes.",
        "unmeasured_insight": "Camera tracking was not enabled, so eye contact could not be measured for this session.",
        "unmeasured_fix": "Allow camera access during recording to unlock presence signals.",
    },
    {
        "key": "posture_score",
        "label": "Posture",
        "category": "presence",
        "unit": "pts",
        "weight": 0.14,
        "target": "≥ 80 pts",
        "target_short": "80",
        "ideal_min": 80.0,
        "ideal_max": 100.0,
        "hard_min": 40.0,
        "hard_max": 105.0,
        "higher_is_better": True,
        "fix": "Keep your shoulders level and sit tall with both feet grounded instead of leaning to one side.",
        "drill": "Wall Reset: sit against a wall for 60 seconds before recording to set a neutral spine, then keep shoulders relaxed and level.",
        "unmeasured_insight": "Body pose could not be tracked because the camera was off or your shoulders were out of frame.",
        "unmeasured_fix": "Frame yourself from the chest up with the camera at eye level.",
    },
    {
        "key": "head_stability_score",
        "label": "Head stability",
        "category": "presence",
        "unit": "pts",
        "weight": 0.08,
        "target": "≥ 80 pts",
        "target_short": "80",
        "ideal_min": 80.0,
        "ideal_max": 100.0,
        "hard_min": 40.0,
        "hard_max": 105.0,
        "higher_is_better": True,
        "fix": "Anchor your head toward the camera and use deliberate nods instead of constant bobbing or swaying.",
        "drill": "Steady Gaze: deliver a 90-second answer while keeping your nose pointed within a fist-width of the lens.",
        "unmeasured_insight": "Head stability was not tracked in this session.",
        "unmeasured_fix": "Enable the camera and keep your face inside the frame.",
    },
    {
        "key": "fidget_score",
        "label": "Restlessness",
        "category": "presence",
        "unit": "pts",
        "weight": 0.05,
        "target": "≤ 15 pts",
        "target_short": "15",
        "ideal_min": 0.0,
        "ideal_max": 15.0,
        "hard_min": -5.0,
        "hard_max": 60.0,
        "higher_is_better": False,
        "fix": "Rest your hands on the desk or in your lap between purposeful gestures.",
        "drill": "Hands Still: answer one question with your hands resting still, allowing yourself only one deliberate gesture per key point.",
        "unmeasured_insight": "Hand movement was not tracked in this session.",
        "unmeasured_fix": "Keep your hands and shoulders visible in the camera frame.",
    },
    {
        "key": "pitch_variance",
        "label": "Vocal variety",
        "category": "voice",
        "unit": "pts",
        "weight": 0.12,
        "target": "≥ 35 pts (expressive)",
        "target_short": "≥ 35",
        "ideal_min": 35.0,
        "ideal_max": 100.0,
        "hard_min": 0.0,
        "hard_max": 105.0,
        "higher_is_better": True,
        "fix": "Emphasise the operative word in each sentence instead of keeping one flat pitch.",
        "drill": "Pitch Ladder: read one paragraph three times, stressing a different word each time and exaggerating the rise and fall.",
        "unmeasured_insight": "Vocal variety could not be measured from this recording.",
        "unmeasured_fix": "Record with a working microphone so pitch can be analysed.",
    },
    {
        "key": "volume_consistency",
        "label": "Volume consistency",
        "category": "voice",
        "unit": "pts",
        "weight": 0.13,
        "target": "≥ 75 pts",
        "target_short": "75",
        "ideal_min": 75.0,
        "ideal_max": 100.0,
        "hard_min": 35.0,
        "hard_max": 105.0,
        "higher_is_better": True,
        "fix": "Project from your diaphragm and keep the same distance from the microphone throughout.",
        "drill": "Three Distances: say the same sentence to someone sitting 1, 2 and 3 metres away, keeping volume steady at every distance.",
        "unmeasured_insight": "Volume consistency could not be measured from this recording.",
        "unmeasured_fix": "Record with a working microphone so loudness can be analysed.",
    },
    {
        "key": "average_wpm",
        "label": "Speaking pace",
        "category": "fluency",
        "unit": "WPM",
        "weight": 0.14,
        "target": "120–160 WPM",
        "target_short": "120–160",
        "ideal_min": 120.0,
        "ideal_max": 160.0,
        "hard_min": 60.0,
        "hard_max": 220.0,
        "higher_is_better": True,
        "fix": "Slow down on transitions and pause at full stops instead of rushing to the next point.",
        "drill": "Metronome Practice: deliver a 60-second answer targeting roughly 130 words, checking your pace after each attempt.",
        "unmeasured_insight": "Speaking pace could not be calculated because no speech was transcribed.",
        "unmeasured_fix": "Record clearly with the microphone on and speak for at least 20 seconds.",
    },
    {
        "key": "filler_words_count",
        "label": "Filler words",
        "category": "fluency",
        "unit": "",
        "weight": 0.12,
        "target": "≤ 2 per minute",
        "target_short": "≤ 2/min",
        "ideal_min": 0.0,
        "ideal_max": 2.0,
        "hard_min": -0.5,
        "hard_max": 10.0,
        "higher_is_better": False,
        "fix": "Replace “um”, “uh” and “like” with a silent pause — silence reads as control.",
        "drill": "Silent Swap: record a 60-second answer and close your mouth for one full second every time you feel a filler coming.",
        "unmeasured_insight": "Filler words could not be counted because no speech was transcribed.",
        "unmeasured_fix": "Record clearly with the microphone on.",
    },
    {
        "key": "pauses_count",
        "label": "Long pauses",
        "category": "fluency",
        "unit": "",
        "weight": 0.04,
        "target": "≤ 5 long pauses",
        "target_short": "≤ 5",
        "ideal_min": 0.0,
        "ideal_max": 5.0,
        "hard_min": -0.5,
        "hard_max": 15.0,
        "higher_is_better": False,
        "fix": "If you lose your thread, summarise the point so far instead of stopping for long stretches.",
        "drill": "Bridge Practice: practise three go-to bridging phrases you can use when you need a moment to think.",
        "unmeasured_insight": "Long pauses could not be measured because no speech was transcribed.",
        "unmeasured_fix": "Record clearly with the microphone on.",
    },
]

SPEC_BY_KEY = {spec["key"]: spec for spec in METRIC_SPECS}

CATEGORIES = [
    {"key": "presence", "label": "Presence", "description": "Eye contact, posture, stability and stillness"},
    {"key": "voice", "label": "Voice", "description": "Pitch variety and volume control"},
    {"key": "fluency", "label": "Fluency", "description": "Pace, filler words and pauses"},
]

STATUS_META = {
    "strong": {"label": "Strength", "severity": "none"},
    "on_track": {"label": "On track", "severity": "low"},
    "needs_work": {"label": "Needs work", "severity": "medium"},
    "critical": {"label": "Priority fix", "severity": "high"},
    "not_measured": {"label": "Not measured", "severity": "none"},
}


def _score_metric(spec: Dict[str, Any], value: float) -> float:
    """Normalise a raw metric to a 0-100 score relative to its ideal band."""
    ideal_min = spec["ideal_min"]
    ideal_max = spec["ideal_max"]
    hard_min = spec["hard_min"]
    hard_max = spec["hard_max"]

    if ideal_min <= value <= ideal_max:
        return 100.0
    if value < ideal_min:
        span = max(ideal_min - hard_min, 1e-6)
        return _clamp((value - hard_min) / span * 100.0)
    span = max(hard_max - ideal_max, 1e-6)
    return _clamp(100.0 - (value - ideal_max) / span * 100.0)


def _status_from_score(score: Optional[float]) -> str:
    """Status for aggregates (category / overall / per-session metric score)."""
    if score is None:
        return "not_measured"
    if score >= 85.0:
        return "strong"
    if score >= 70.0:
        return "on_track"
    if score >= 50.0:
        return "needs_work"
    return "critical"


def _status_for_metric(score: Optional[float], in_ideal_band: bool) -> str:
    """A metric is only a 'Strength' when it is actually inside its ideal band."""
    if score is None:
        return "not_measured"
    if in_ideal_band:
        return "strong"
    if score >= 70.0:
        return "on_track"
    if score >= 45.0:
        return "needs_work"
    return "critical"


def _fmt_value(spec: Dict[str, Any], value: float) -> str:
    key = spec["key"]
    if key in ("eye_contact_percentage",):
        return f"{value:.0f}%"
    if key == "average_wpm":
        return f"{value:.0f} WPM"
    if key == "filler_words_count":
        return f"{value:.0f} filler{'s' if value != 1 else ''}"
    if key == "pauses_count":
        return f"{value:.0f} pause{'s' if value != 1 else ''}"
    return f"{value:.0f} {spec['unit']}".strip()


def _metric_insight(spec: Dict[str, Any], value: float, score: float, status: str, duration_seconds: float) -> str:
    key = spec["key"]
    target_short = spec["target_short"]

    if key == "eye_contact_percentage":
        if status == "strong":
            return f"Strong camera presence — you looked at the lens for {value:.0f}% of the session."
        if value < 70:
            return f"Eye contact was {value:.0f}% of the session, below the 70% target. Aim to return to the lens at each new point."
        return f"Eye contact was {value:.0f}% of the session."

    if key == "posture_score":
        if status == "strong":
            return f"Posture stayed upright and balanced ({value:.0f}/100)."
        return f"Posture scored {value:.0f}/100 against a target of {target_short}. Shoulders drifting or leaning lower your presence."

    if key == "head_stability_score":
        if status == "strong":
            return f"Head movement was controlled and steady ({value:.0f}/100)."
        return f"Head stability was {value:.0f}/100. Frequent bobbing or swaying pulls focus from your message."

    if key == "fidget_score":
        if status == "strong":
            return "Hand and body movement stayed calm and purposeful."
        return f"Restlessness scored {value:.0f} against a target of {target_short} or less. Extra hand movement distracts from your points."

    if key == "pitch_variance":
        if status == "strong":
            return f"Vocal variety was expressive without being erratic ({value:.0f}/100)."
        return f"Vocal variety was low ({value:.0f}/100) — emphasis was flat. Vary stress on key words."

    if key == "volume_consistency":
        if status == "strong":
            return f"Volume stayed consistent through the session ({value:.0f}/100)."
        return f"Volume consistency was {value:.0f}/100. Drops and spikes make parts of your answer harder to follow."

    if key == "average_wpm":
        if status == "strong":
            return f"Pace was comfortable at {value:.0f} WPM (ideal 120–160)."
        if value > 160:
            return f"You spoke at {value:.0f} WPM, above the 120–160 range. Rush makes complex points harder to absorb."
        return f"You spoke at {value:.0f} WPM, below the 120–160 range. Slightly more momentum will keep listeners engaged."

    if key == "filler_words_count":
        minutes = max(duration_seconds / 60.0, 1.0 / 60.0) if duration_seconds else 1.0
        rate = value / minutes if duration_seconds else value
        if status == "strong":
            return f"Only {value:.0f} filler word{'s' if value != 1 else ''} — vocabulary stayed clean."
        if duration_seconds:
            return f"{value:.0f} filler word{'s' if value != 1 else ''} ({rate:.1f}/min), above the 2/min target. Pauses are stronger than fillers."
        return f"{value:.0f} filler words detected — aim for 2 or fewer per minute."

    if key == "pauses_count":
        if status == "strong":
            return f"Pauses were well controlled ({value:.0f} long pause{'s' if value != 1 else ''})."
        return f"{value:.0f} long pauses detected. Too many stalls break the flow of your answer."

    return f"{spec['label']}: {_fmt_value(spec, value)} (target {spec['target']})."


def _extract_raw(metrics: Any, key: str) -> Optional[float]:
    value = _value_of(metrics, key, None)
    if value is None:
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    # Negative values are used by the pipeline as an "unmeasured" sentinel.
    if value < 0:
        return None
    return value


def analyze_metrics(metrics: Any, duration_seconds: float = 0.0) -> Dict[str, Any]:
    """Return a full, explainable gap analysis for one session's metrics."""
    duration = float(duration_seconds or 0.0)
    gaps: List[Dict[str, Any]] = []
    category_buckets: Dict[str, List[Dict[str, float]]] = {c["key"]: [] for c in CATEGORIES}
    total_weight = 0.0
    weighted_total = 0.0

    for spec in METRIC_SPECS:
        key = spec["key"]
        raw = _extract_raw(metrics, key)
        weight = float(spec["weight"])

        if raw is None:
            meta = STATUS_META["not_measured"]
            gaps.append({
                "metric": key,
                "label": spec["label"],
                "category": spec["category"],
                "unit": spec["unit"],
                "current": None,
                "current_display": "—",
                "target": spec["target"],
                "target_short": spec["target_short"],
                "score": None,
                "weight": weight,
                "status": "not_measured",
                "status_label": meta["label"],
                "severity": meta["severity"],
                "higher_is_better": spec["higher_is_better"],
                "insight": spec["unmeasured_insight"],
                "fix": spec["unmeasured_fix"],
                "drill": None,
                "priority": 0.0,
            })
            continue

        # Filler words are scored per minute so short and long sessions compare fairly.
        if key == "filler_words_count" and duration >= 15.0:
            scoring_value = raw / (duration / 60.0)
        elif key == "pauses_count" and duration >= 15.0:
            scoring_value = raw
        else:
            scoring_value = raw

        score = _score_metric(spec, scoring_value)
        in_band = spec["ideal_min"] <= scoring_value <= spec["ideal_max"]
        status = _status_for_metric(score, in_band)
        meta = STATUS_META[status]
        insight = _metric_insight(spec, raw, score, status, duration)

        gap_points = round(100.0 - score, 1)
        priority = round(gap_points * weight, 2)

        gaps.append({
            "metric": key,
            "label": spec["label"],
            "category": spec["category"],
            "unit": spec["unit"],
            "current": round(raw, 2),
            "current_display": _fmt_value(spec, raw),
            "target": spec["target"],
            "target_short": spec["target_short"],
            "score": round(score, 1),
            "gap_points": gap_points,
            "weight": weight,
            "status": status,
            "status_label": meta["label"],
            "severity": meta["severity"],
            "higher_is_better": spec["higher_is_better"],
            "insight": insight,
            "fix": spec["fix"] if status != "strong" else None,
            "drill": spec["drill"] if status != "strong" else None,
            "priority": priority,
        })

        total_weight += weight
        weighted_total += score * weight
        category_buckets[spec["category"]].append({"score": score, "weight": weight})

    overall_score = round(weighted_total / total_weight, 1) if total_weight > 0 else 0.0
    overall_status = _status_from_score(overall_score if total_weight > 0 else None)

    category_scores: Dict[str, Any] = {}
    for cat in CATEGORIES:
        bucket = category_buckets[cat["key"]]
        cat_weight = sum(item["weight"] for item in bucket)
        if cat_weight > 0:
            cat_score = round(sum(item["score"] * item["weight"] for item in bucket) / cat_weight, 1)
            category_scores[cat["key"]] = {
                "key": cat["key"],
                "label": cat["label"],
                "description": cat["description"],
                "score": cat_score,
                "status": _status_from_score(cat_score),
            }
        else:
            category_scores[cat["key"]] = {
                "key": cat["key"],
                "label": cat["label"],
                "description": cat["description"],
                "score": None,
                "status": "not_measured",
            }

    measured_gaps = [g for g in gaps if g["status"] != "not_measured"]
    improvement_gaps = sorted(
        [g for g in measured_gaps if g["status"] in ("critical", "needs_work", "on_track")],
        key=lambda g: (SEVERITY_ORDER[g["severity"]], g["priority"], -g["score"]),
        reverse=True,
    )
    strengths = [g for g in measured_gaps if g["status"] == "strong"]
    priority_fixes = [g for g in improvement_gaps if g["status"] in ("critical", "needs_work")][:3]
    if not priority_fixes:
        # On-track signals are not urgent fixes; only surface them if nothing is strong.
        on_track = [g for g in improvement_gaps if g["status"] == "on_track"]
        if not strengths:
            priority_fixes = on_track[:2]

    grade = {
        "strong": "Excellent",
        "on_track": "Strong",
        "needs_work": "Developing",
        "critical": "Needs focus",
        "not_measured": "Pending",
    }[overall_status]

    return {
        "overall_score": int(round(overall_score)),
        "overall_score_exact": overall_score,
        "overall_status": overall_status,
        "grade": grade,
        "measured_metrics": len(measured_gaps),
        "total_metrics": len(METRIC_SPECS),
        "category_scores": category_scores,
        "gaps": sorted(gaps, key=lambda g: (-g["priority"], g["metric"])),
        "priority_fixes": priority_fixes,
        "strengths": strengths,
        "summary": _build_session_summary(overall_score, grade, priority_fixes, strengths),
    }


def _build_session_summary(score: float, grade: str, priority_fixes: List[Dict[str, Any]], strengths: List[Dict[str, Any]]) -> str:
    if not strengths and not priority_fixes:
        return "Not enough signals were recorded to generate an analysis yet."
    parts = [f"Overall delivery score {round(score)}/100 ({grade})."]
    if priority_fixes:
        names = ", ".join(g["label"].lower() for g in priority_fixes[:3])
        parts.append(f"Priority adjustments: {names}.")
    if strengths:
        names = ", ".join(g["label"].lower() for g in strengths[:3])
        parts.append(f"What is already working: {names}.")
    return " ".join(parts)


def analyze_session(session: Any) -> Dict[str, Any]:
    """Analyze an ORM/dict session object including its metrics relationship."""
    metrics = _value_of(session, "metrics", None)
    if metrics is None:
        return {
            "overall_score": 0,
            "overall_score_exact": 0.0,
            "overall_status": "not_measured",
            "grade": "Pending",
            "measured_metrics": 0,
            "total_metrics": len(METRIC_SPECS),
            "category_scores": {
                c["key"]: {
                    "key": c["key"],
                    "label": c["label"],
                    "description": c["description"],
                    "score": None,
                    "status": "not_measured",
                }
                for c in CATEGORIES
            },
            "gaps": [],
            "priority_fixes": [],
            "strengths": [],
            "summary": "Metrics have not been analysed for this session yet.",
        }
    duration = float(_value_of(session, "duration_seconds", 0) or 0)
    return analyze_metrics(metrics, duration)


def compare_sessions(current: Dict[str, Any], previous: Optional[Dict[str, Any]],
                     previous_session_id: Optional[str] = None,
                     previous_date: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Compare the current session's gap analysis with the previous session."""
    if previous is None:
        return None

    previous_gaps = {g["metric"]: g for g in previous.get("gaps", [])}
    metric_deltas: List[Dict[str, Any]] = []

    for gap in current.get("gaps", []):
        key = gap["metric"]
        prev = previous_gaps.get(key)
        if gap["score"] is None or not prev or prev.get("score") is None:
            continue
        delta = round(gap["score"] - prev["score"], 1)
        raw_delta = None
        if gap.get("current") is not None and prev.get("current") is not None:
            raw_delta = round(gap["current"] - prev["current"], 2)
        direction = "improved" if delta >= 2 else "declined" if delta <= -2 else "stable"
        metric_deltas.append({
            "metric": key,
            "label": gap["label"],
            "unit": gap["unit"],
            "current": gap.get("current"),
            "current_display": gap.get("current_display"),
            "previous": prev.get("current"),
            "previous_display": prev.get("current_display"),
            "raw_delta": raw_delta,
            "score_current": gap["score"],
            "score_previous": prev["score"],
            "score_delta": delta,
            "direction": direction,
        })

    overall_delta = round(current.get("overall_score_exact", 0) - previous.get("overall_score_exact", 0), 1)
    overall_direction = "improved" if overall_delta >= 2 else "declined" if overall_delta <= -2 else "stable"

    category_deltas: Dict[str, Any] = {}
    for key, cat in current.get("category_scores", {}).items():
        prev_cat = previous.get("category_scores", {}).get(key, {})
        if cat.get("score") is not None and prev_cat.get("score") is not None:
            d = round(cat["score"] - prev_cat["score"], 1)
            category_deltas[key] = {
                "label": cat["label"],
                "current": cat["score"],
                "previous": prev_cat["score"],
                "delta": d,
                "direction": "improved" if d >= 2 else "declined" if d <= -2 else "stable",
            }

    return {
        "previous_session_id": previous_session_id,
        "previous_date": previous_date,
        "overall_current": current.get("overall_score"),
        "overall_previous": previous.get("overall_score"),
        "overall_delta": overall_delta,
        "overall_direction": overall_direction,
        "metrics": metric_deltas,
        "categories": category_deltas,
    }


def _direction_from_delta(score_delta: float) -> str:
    if score_delta >= 3:
        return "improving"
    if score_delta <= -3:
        return "declining"
    return "stable"


def build_progress_report(sessions: List[Any]) -> Dict[str, Any]:
    """Build a chronological progress report across all sessions that have metrics."""
    with_metrics = [s for s in sessions if _value_of(s, "metrics", None) is not None]
    chronological = sorted(with_metrics, key=lambda s: _value_of(s, "created_at", datetime.min))

    if not chronological:
        return {
            "sessions_analyzed": 0,
            "total_practice_seconds": 0,
            "has_enough_data": False,
            "has_baseline": False,
            "overall": {
                "first": None, "latest": None, "average": None, "best": None,
                "change": 0.0, "change_pct": 0.0, "direction": "stable",
            },
            "categories": {},
            "metrics": [],
            "score_history": [],
            "recurring_gaps": [],
            "strengths": [],
            "summary": "Record your first session to start tracking your progress.",
        }

    analyses = []
    for sess in chronological:
        analysis = analyze_session(sess)
        analyses.append((sess, analysis))

    def iso(value: Any) -> str:
        if isinstance(value, datetime):
            return value.isoformat()
        return str(value or "")

    # Score history
    score_history = []
    for sess, analysis in analyses:
        created = _value_of(sess, "created_at")
        score_history.append({
            "id": _value_of(sess, "id", ""),
            "date": iso(created),
            "label": created.strftime("%b %d") if isinstance(created, datetime) else "",
            "score": analysis["overall_score"],
            "mode": _value_of(sess, "mode", "interview") or "interview",
            "title": _value_of(sess, "title", "Practice session") or "Practice session",
        })

    scores = [a["overall_score"] for _, a in analyses]
    first_score = scores[0]
    latest_score = scores[-1]
    avg_score = round(sum(scores) / len(scores), 1)
    change = round(latest_score - first_score, 1)
    change_pct = round((change / first_score * 100.0), 1) if first_score else 0.0

    # Per-metric analytics
    metrics_report: List[Dict[str, Any]] = []
    for spec in METRIC_SPECS:
        key = spec["key"]
        history: List[Dict[str, Any]] = []
        for sess, analysis in analyses:
            gap = next((g for g in analysis["gaps"] if g["metric"] == key), None)
            if not gap or gap["score"] is None or gap.get("current") is None:
                continue
            created = _value_of(sess, "created_at")
            history.append({
                "date": iso(created),
                "label": created.strftime("%b %d") if isinstance(created, datetime) else "",
                "value": gap["current"],
                "score": gap["score"],
                "status": gap["status"],
                "session_id": _value_of(sess, "id", ""),
            })
        if not history:
            continue

        scores_h = [h["score"] for h in history]
        values_h = [h["value"] for h in history]
        score_first = scores_h[0]
        score_latest = scores_h[-1]
        score_change = round(score_latest - score_first, 1)
        recent = scores_h[-3:]
        earlier = scores_h[-6:-3] if len(scores_h) > 3 else scores_h[:-1]
        recent_change = round(
            (sum(recent) / len(recent)) - (sum(earlier) / len(earlier)), 1
        ) if earlier else score_change

        if spec["higher_is_better"]:
            best_value = max(values_h)
        else:
            best_value = min(values_h)

        metrics_report.append({
            "metric": key,
            "label": spec["label"],
            "category": spec["category"],
            "unit": spec["unit"],
            "target": spec["target"],
            "target_short": spec["target_short"],
            "higher_is_better": spec["higher_is_better"],
            "current": values_h[-1],
            "current_display": _fmt_value(spec, values_h[-1]),
            "first": values_h[0],
            "first_display": _fmt_value(spec, values_h[0]),
            "average": round(sum(values_h) / len(values_h), 2),
            "best": best_value,
            "score_current": score_latest,
            "score_first": score_first,
            "score_average": round(sum(scores_h) / len(scores_h), 1),
            "score_change": score_change,
            "recent_change": recent_change,
            "direction": _direction_from_delta(score_change),
            "status": history[-1].get("status", _status_from_score(score_latest)),
            "data_points": len(history),
            "history": history,
        })

    # Category aggregates (first vs latest measured)
    category_report: Dict[str, Any] = {}
    for cat in CATEGORIES:
        cat_key = cat["key"]
        cat_history = []
        for sess, analysis in analyses:
            cat_score = analysis["category_scores"].get(cat_key, {}).get("score")
            if cat_score is not None:
                cat_history.append(cat_score)
        if cat_history:
            delta = round(cat_history[-1] - cat_history[0], 1)
            category_report[cat_key] = {
                "key": cat_key,
                "label": cat["label"],
                "description": cat["description"],
                "current": round(cat_history[-1], 1),
                "first": round(cat_history[0], 1),
                "average": round(sum(cat_history) / len(cat_history), 1),
                "change": delta,
                "direction": _direction_from_delta(delta),
            }
        else:
            category_report[cat_key] = {
                "key": cat_key, "label": cat["label"], "description": cat["description"],
                "current": None, "first": None, "average": None, "change": 0.0, "direction": "stable",
            }

    # Recurring gaps across recent measured sessions
    gap_counts: Dict[str, Dict[str, Any]] = {}
    recent_analyses = analyses[-10:]
    for _, analysis in recent_analyses:
        for gap in analysis["gaps"]:
            if gap["score"] is None or gap["status"] == "strong":
                continue
            if gap["status"] == "on_track" and gap["severity"] == "low":
                continue
            entry = gap_counts.setdefault(gap["metric"], {
                "metric": gap["metric"],
                "label": gap["label"],
                "category": gap["category"],
                "count": 0,
                "scores": [],
                "statuses": [],
                "fix": gap.get("fix"),
                "drill": gap.get("drill"),
                "target": gap["target"],
                "unit": gap["unit"],
            })
            entry["count"] += 1
            entry["scores"].append(gap["score"])
            entry["statuses"].append(gap["status"])

    recurring_gaps = []
    for entry in gap_counts.values():
        gap_average_score = round(sum(entry["scores"]) / len(entry["scores"]), 1)
        gap_latest_score = entry["scores"][-1]
        recurring_gaps.append({
            "metric": entry["metric"],
            "label": entry["label"],
            "category": entry["category"],
            "count": entry["count"],
            "sessions_considered": len(recent_analyses),
            "average_score": gap_average_score,
            "latest_score": gap_latest_score,
            "latest_status": _status_from_score(gap_latest_score),
            "fix": entry["fix"],
            "drill": entry["drill"],
            "target": entry["target"],
        })
    recurring_gaps.sort(key=lambda g: (-g["count"], g["latest_score"]))

    strength_counts: Dict[str, Dict[str, Any]] = {}
    for _, analysis in analyses[-10:]:
        for gap in analysis["strengths"]:
            entry = strength_counts.setdefault(gap["metric"], {
                "metric": gap["metric"], "label": gap["label"], "count": 0,
            })
            entry["count"] += 1
    strengths = sorted(strength_counts.values(), key=lambda s: -s["count"])

    total_practice = sum(int(_value_of(s, "duration_seconds", 0) or 0) for s in chronological)
    premeasured_count = len([s for s in chronological if _value_of(s, "status", "") == "feedback_ready"])

    if len(chronological) < 2:
        summary = (
            "This is your baseline session. Record one more session to unlock "
            "session-over-session comparison and trend tracking."
        )
    elif change > 0:
        summary = (
            f"Overall delivery score is up {abs(change):.0f} points "
            f"({abs(change_pct):.1f}%) since your first session."
        )
    elif change < 0:
        summary = (
            f"Overall delivery score is {abs(change):.0f} points below your first session. "
            "Focus on the recurring gaps below to rebuild momentum."
        )
    else:
        summary = "Overall delivery score has held steady since your first session."

    return {
        "sessions_analyzed": len(chronological),
        "sessions_with_feedback": premeasured_count,
        "total_practice_seconds": total_practice,
        "has_enough_data": len(chronological) >= 2,
        "has_baseline": len(chronological) >= 1,
        "overall": {
            "first": first_score,
            "latest": latest_score,
            "average": avg_score,
            "best": max(scores),
            "change": change,
            "change_pct": change_pct,
            "direction": _direction_from_delta(change),
        },
        "categories": category_report,
        "metrics": metrics_report,
        "score_history": score_history,
        "recurring_gaps": recurring_gaps[:6],
        "strengths": strengths[:5],
        "summary": summary,
    }
