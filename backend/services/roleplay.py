"""Roleplay session orchestration: turns, rubric scoring and final assessment."""
import json
import os
import uuid
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from agents.coach_chat import answer_question
from agents.coaching import CoachingAgent
from agents.content_judge import aggregate_content_scores, score_answer
from agents.dialogue import closing_message, generate_next_question
from agents.fusion import MetricFusionAgent
from database.models import ChatMessage, ContentScore, Session as SessionModel, Turn
from schemas.metrics import MetricsBase
from services.analysis import analyze_session, build_progress_report
from services.signal_processing import SignalProcessingService
from services.speech_metrics import SpeechMetricsService
from services.timeline_builder import TimelineBuilderService
from services.transcription import TranscriptionService
from utils.logger import get_logger

logger = get_logger(__name__)

UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)
ALLOWED_AUDIO_EXTENSIONS = {".wav", ".webm", ".mp3", ".m4a", ".ogg", ".mp4", ".aac", ".flac"}
MAX_UPLOAD_BYTES = 60 * 1024 * 1024


# ----------------- SERIALIZATION -----------------

def serialize_turn(turn: Turn) -> Dict[str, Any]:
    return {
        "id": turn.id,
        "session_id": turn.session_id,
        "turn_index": turn.turn_index,
        "role": turn.role,
        "text": turn.text,
        "transcript": turn.transcript,
        "start_seconds": turn.start_seconds,
        "duration_seconds": turn.duration_seconds,
        "metrics": turn.metrics_json or {},
        "created_at": turn.created_at,
    }


def serialize_content_score(score: ContentScore) -> Dict[str, Any]:
    return {
        "id": score.id,
        "session_id": score.session_id,
        "turn_id": score.turn_id,
        "dimension": score.dimension,
        "dimension_label": score.dimension_label,
        "score": score.score,
        "evidence_quote": score.evidence_quote,
        "rationale": score.rationale,
        "model": score.model,
        "prompt_version": score.prompt_version,
        "created_at": score.created_at,
    }


# ----------------- TURN HELPERS -----------------

def list_turns(db: Session, session_id: str) -> List[Turn]:
    return (
        db.query(Turn)
        .filter(Turn.session_id == session_id)
        .order_by(Turn.turn_index.asc())
        .all()
    )


def list_content_scores(db: Session, session_id: str) -> List[ContentScore]:
    return (
        db.query(ContentScore)
        .filter(ContentScore.session_id == session_id)
        .order_by(ContentScore.created_at.asc())
        .all()
    )


def list_chat_messages(db: Session, session_id: str) -> List[ChatMessage]:
    return (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc())
        .all()
    )


def create_opening_turn(db: Session, session: SessionModel, persona: Dict[str, Any]) -> Turn:
    existing = (
        db.query(Turn)
        .filter(Turn.session_id == session.id, Turn.turn_index == 0)
        .first()
    )
    if existing:
        return existing
    opening = Turn(
        session_id=session.id,
        turn_index=0,
        role="persona",
        text=persona["opening_question"],
        transcript=persona["opening_question"],
        start_seconds=0.0,
        duration_seconds=0.0,
        words_json=[],
        metrics_json={},
    )
    db.add(opening)
    db.commit()
    db.refresh(opening)
    return opening


def _approx_words(text: str, start_seconds: float) -> List[Dict[str, Any]]:
    words = []
    cursor = max(start_seconds, 0.0)
    for raw in (text or "").split():
        duration = 0.32
        words.append({
            "word": raw,
            "start": round(cursor, 2),
            "end": round(cursor + duration, 2),
        })
        cursor += duration + 0.06
    return words


def _save_audio(session_id: str, turn_index: int, audio: Any) -> Tuple[str, bytes]:
    filename = getattr(audio, "filename", "") or "recording.wav"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise ValueError(f"Unsupported audio format. Allowed: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}")
    content = audio.file.read()
    if not content:
        raise ValueError("The uploaded answer file is empty")
    if len(content) > MAX_UPLOAD_BYTES:
        raise ValueError("Audio file is too large (max 60 MB)")
    path = os.path.join(UPLOAD_DIR, f"{session_id}_turn_{turn_index}{ext}")
    with open(path, "wb") as fh:
        fh.write(content)
    return path, content


def _aggregate_metrics(turns: List[Turn]) -> Tuple[MetricsBase, int, str]:
    user_turns = [t for t in turns if t.role == "user"]
    total_duration = max(
        [float(t.start_seconds or 0) + float(t.duration_seconds or 0) for t in user_turns] or [0.0]
    )
    total_words = sum(len((t.transcript or "").split()) for t in user_turns)
    wpm = (total_words / (total_duration / 60.0)) if total_duration > 0 else -1.0

    def weighted(key: str, fallback: float = -1.0) -> float:
        total_weight = 0.0
        total = 0.0
        for turn in user_turns:
            metrics = turn.metrics_json or {}
            value = metrics.get(key)
            try:
                value = float(value) if value is not None else -1.0
            except (TypeError, ValueError):
                value = -1.0
            if value < 0:
                continue
            weight = max(float(turn.duration_seconds or 0), 1.0)
            total += value * weight
            total_weight += weight
        return round(total / total_weight, 2) if total_weight else fallback

    filler = 0.0
    pauses = 0.0
    filler_measured = False
    pauses_measured = False
    for turn in user_turns:
        metrics = turn.metrics_json or {}
        try:
            value = float(metrics.get("filler_words_count", -1))
        except (TypeError, ValueError):
            value = -1
        if value >= 0:
            filler += value
            filler_measured = True
        try:
            value = float(metrics.get("pauses_count", -1))
        except (TypeError, ValueError):
            value = -1
        if value >= 0:
            pauses += value
            pauses_measured = True

    pitch_label = "Not measured"
    for turn in user_turns:
        label = (turn.metrics_json or {}).get("pitch_label")
        if label and label != "Not measured":
            pitch_label = label
            break

    metrics = MetricsBase(
        eye_contact_percentage=weighted("eye_contact_percentage"),
        posture_score=weighted("posture_score"),
        head_stability_score=weighted("head_stability_score"),
        fidget_score=weighted("fidget_score"),
        pitch_variance=weighted("pitch_variance"),
        pitch_label=pitch_label,
        volume_consistency=weighted("volume_consistency"),
        average_wpm=round(wpm, 2) if wpm >= 0 else -1.0,
        filler_words_count=int(filler) if filler_measured else -1,
        pauses_count=int(pauses) if pauses_measured else -1,
    )
    transcript = " ".join((t.transcript or t.text or "").strip() for t in user_turns if (t.transcript or t.text)).strip()
    return metrics, int(round(total_duration)), transcript


def finalize_session(db: Session, session: SessionModel) -> SessionModel:
    """Aggregate turn metrics, generate delivery feedback and close the session."""
    if session.status == "feedback_ready":
        return session

    turns = list_turns(db, session.id)
    metrics, duration, transcript = _aggregate_metrics(turns)

    # Save aggregate delivery metrics.
    from repositories.session import SessionRepository
    SessionRepository.save_metrics(db, session.id, metrics)
    session = SessionRepository.get_by_id(db, session.id, session.user_id)
    session.duration_seconds = max(duration, 1)
    session.transcript_text = transcript
    db.commit()
    db.refresh(session)

    # Combined timeline from absolute word timestamps across turns.
    combined_words: List[Dict[str, Any]] = []
    for turn in turns:
        if turn.role != "user":
            continue
        turn_start = float(turn.start_seconds or 0)
        for word in (turn.words_json or []):
            combined_words.append({
                "word": word.get("word", ""),
                "start": round(turn_start + float(word.get("start", 0) or 0), 2),
                "end": round(turn_start + float(word.get("end", 0) or 0), 2),
            })
    speech_info = SpeechMetricsService.analyze_speech(combined_words, max(duration, 1))
    pauses_list = speech_info.get("pauses_list", [])
    timeline_items = TimelineBuilderService.build_timeline(
        words=combined_words,
        pauses=pauses_list,
        pitch_label=session.metrics.pitch_label if session.metrics else "Medium",
    )
    SessionRepository.save_timeline(db, session.id, timeline_items)

    # Delivery coaching feedback uses the existing agent (and its rule fallback).
    feedback = CoachingAgent().generate_feedback(session.metrics, transcript)
    SessionRepository.save_feedback(db, session.id, feedback)
    SessionRepository.update_status(db, session.id, "feedback_ready")
    db.refresh(session)
    return session


def submit_user_turn(
    db: Session,
    session: SessionModel,
    persona: Dict[str, Any],
    audio: Any = None,
    text: Optional[str] = None,
    visual_metrics: Optional[Dict[str, Any]] = None,
    start_seconds: float = 0.0,
) -> Dict[str, Any]:
    """Create one user answer turn, score it, and return the persona's reaction."""
    if session.status == "feedback_ready":
        raise ValueError("This roleplay session is already complete.")
    if not session.roleplay:
        raise ValueError("This session is not a roleplay session.")

    turns = list_turns(db, session.id)
    user_turns = [t for t in turns if t.role == "user"]
    if len(user_turns) >= int(persona.get("max_turns", 4)):
        raise ValueError("Maximum number of turns reached. Complete the session to get the assessment.")

    next_index = (max([t.turn_index for t in turns], default=0) + 1) if turns else 0
    transcript = (text or "").strip()
    words: List[Dict[str, Any]] = []
    audio_metrics = {"pitch_variance": -1.0, "pitch_label": "Not measured", "volume_consistency": -1.0}
    audio_path = None
    duration = 0.0

    if audio is not None and getattr(audio, "filename", ""):
        audio_path, _ = _save_audio(session.id, next_index, audio)
        transcriber = TranscriptionService()
        result = transcriber.transcribe(audio_path)
        if result.get("is_mock") or not (result.get("text") or "").strip():
            raise ValueError(
                "The answer could not be transcribed. Please record again with a working microphone."
            )
        transcript = (result.get("text") or "").strip()
        words = result.get("words") or []
        duration = float(result.get("duration") or 0)
        audio_metrics = SignalProcessingService.analyze_audio(audio_path)
    else:
        if not transcript:
            raise ValueError("Provide an audio recording or a text answer.")
        duration = max(len(transcript.split()) * 0.38, 1.0)
        words = _approx_words(transcript, 0.0)

    if not words:
        words = _approx_words(transcript, 0.0)
    if duration <= 0:
        duration = max((float(w.get("end", 0) or 0) for w in words), default=0.0)
    duration = max(duration, 1.0)

    speech_metrics = SpeechMetricsService.analyze_speech(words, duration)
    fused = MetricFusionAgent.fuse_metrics(
        video_metrics=visual_metrics or {},
        audio_metrics=audio_metrics,
        speech_metrics=speech_metrics,
    )

    turn = Turn(
        session_id=session.id,
        turn_index=next_index,
        role="user",
        text=transcript,
        transcript=transcript,
        audio_file_path=audio_path,
        start_seconds=max(float(start_seconds or 0), 0.0),
        duration_seconds=round(duration, 2),
        words_json=words,
        metrics_json=fused.model_dump(),
    )
    db.add(turn)
    db.commit()
    db.refresh(turn)

    # Rubric scoring for this answer.
    question = ""
    for previous in reversed(turns):
        if previous.role == "persona":
            question = previous.text or ""
            break
    scores = score_answer(persona, question, transcript, turn_index=next_index)
    score_rows: List[ContentScore] = []
    for score in scores:
        row = ContentScore(
            session_id=session.id,
            turn_id=turn.id,
            dimension=score["dimension"],
            dimension_label=score["dimension_label"],
            score=score["score"],
            evidence_quote=score["evidence_quote"],
            rationale=score["rationale"],
            model=score["model"],
            prompt_version=score["prompt_version"],
        )
        db.add(row)
        score_rows.append(row)
    db.commit()
    for row in score_rows:
        db.refresh(row)

    turns = list_turns(db, session.id)
    user_turns = [t for t in turns if t.role == "user"]
    is_complete = len(user_turns) >= int(persona.get("max_turns", 4))

    if is_complete:
        closing = closing_message(persona)
        next_turn = Turn(
            session_id=session.id,
            turn_index=max(t.turn_index for t in turns) + 1,
            role="persona",
            text=closing["reply"],
            transcript=closing["reply"],
            start_seconds=float(turn.start_seconds) + float(turn.duration_seconds),
            duration_seconds=0.0,
            words_json=[],
            metrics_json={"model": closing["model"]},
        )
        db.add(next_turn)
        db.commit()
        db.refresh(next_turn)
        finalize_session(db, session)
    else:
        reply = generate_next_question(
            persona,
            turns,
            last_answer=transcript,
            question_number=len(user_turns) + 1,
        )
        next_turn = Turn(
            session_id=session.id,
            turn_index=max(t.turn_index for t in turns) + 1,
            role="persona",
            text=reply["reply"],
            transcript=reply["reply"],
            start_seconds=float(turn.start_seconds) + float(turn.duration_seconds),
            duration_seconds=0.0,
            words_json=[],
            metrics_json={"model": reply["model"]},
        )
        db.add(next_turn)
        db.commit()
        db.refresh(next_turn)
        SessionRepository_update_status(db, session.id, "analyzing")

    db.refresh(session)
    return {
        "answer_turn": serialize_turn(turn),
        "next_turn": serialize_turn(next_turn),
        "content_scores": [serialize_content_score(row) for row in score_rows],
        "is_complete": is_complete,
        "user_turns": len(user_turns),
        "max_turns": int(persona.get("max_turns", 4)),
        "session_status": session.status,
    }


def SessionRepository_update_status(db: Session, session_id: str, status: str) -> None:
    from repositories.session import SessionRepository
    SessionRepository.update_status(db, session_id, status)


def end_session_early(db: Session, session: SessionModel, persona: Dict[str, Any]) -> SessionModel:
    turns = list_turns(db, session.id)
    if not any(t.role == "user" for t in turns):
        raise ValueError("Answer at least one question before ending the session.")
    if session.status != "feedback_ready":
        closing = closing_message(persona)
        next_index = max([t.turn_index for t in turns], default=0) + 1
        closing_turn = Turn(
            session_id=session.id,
            turn_index=next_index,
            role="persona",
            text=closing["reply"],
            transcript=closing["reply"],
            start_seconds=max(
                [float(t.start_seconds or 0) + float(t.duration_seconds or 0) for t in turns] or [0]
            ),
            duration_seconds=0.0,
            words_json=[],
            metrics_json={"model": closing["model"]},
        )
        db.add(closing_turn)
        db.commit()
        finalize_session(db, session)
        db.refresh(session)
    return session


def build_chat_response(
    db: Session,
    session: SessionModel,
    message: str,
) -> Dict[str, Any]:
    turns = list_turns(db, session.id)
    scores = list_content_scores(db, session.id)
    history = list_chat_messages(db, session.id)
    analysis = analyze_session(session)
    try:
        from repositories.session import SessionRepository
        user_sessions = SessionRepository.list_by_user(db, session.user_id)
        progress = build_progress_report(user_sessions)
    except Exception:
        progress = None
    result = answer_question(
        session=session,
        turns=turns,
        content_scores=scores,
        analysis=analysis,
        timeline_items=session.timeline_items,
        message=message,
        chat_history=history,
        progress=progress,
    )
    # Persist the exchange so follow-up questions have conversational context.
    db.add(ChatMessage(session_id=session.id, role="user", content=message, citations=[]))
    db.add(ChatMessage(
        session_id=session.id,
        role="coach",
        content=result["answer"],
        citations=result.get("citations", []),
    ))
    db.commit()
    return result
