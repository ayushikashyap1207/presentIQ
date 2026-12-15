import os
import json
from datetime import datetime

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Depends, HTTPException, status, UploadFile, File, Form, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

# Database imports
from database.connection import engine, Base, get_db
from database.models import User, Session as SessionModel
from repositories.user import UserRepository
from repositories.session import SessionRepository

# Schema imports
from schemas.auth import UserCreate, UserUpdate, AccountDelete, UserResponse, Token
from schemas.session import SessionCreate, SessionResponse, SessionDetailResponse
from schemas.metrics import MetricsBase, MetricsResponse
from schemas.feedback import FeedbackBase, FeedbackResponse
from schemas.timeline import TimelineResponse
from schemas.roleplay import (
    PersonaResponse, TurnResponse, TurnSubmitResponse, CompleteSessionResponse,
    ChatRequest, ChatResponse, ChatMessageResponse, ContentScoreResponse,
)

# Auth utilities
from utils.auth import verify_password, get_password_hash, create_access_token, decode_access_token
from routers.auth import router as auth_router
from services.llm import get_llm_client
from utils.logger import get_logger

# Service and Agent imports
from services.transcription import TranscriptionService
from services.signal_processing import SignalProcessingService
from services.speech_metrics import SpeechMetricsService
from services.timeline_builder import TimelineBuilderService
from services.analysis import analyze_session, compare_sessions, build_progress_report
from agents.fusion import MetricFusionAgent
from agents.coaching import CoachingAgent
from agents.trend import TrendAnalysisAgent
from agents.content_judge import aggregate_content_scores
from personas import get_persona, list_personas
import services.roleplay as roleplay_service

# Initialize logging
logger = get_logger(__name__)

# Ensure directories exist
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Initialize database tables
Base.metadata.create_all(bind=engine)


def _run_lightweight_migrations() -> None:
    """Add columns introduced after the first local database was created."""
    if not str(engine.url).startswith("sqlite"):
        return
    try:
        with engine.connect() as conn:
            columns = [row[1] for row in conn.execute(text("PRAGMA table_info(sessions)"))]
            altered = False
            if columns and "mode" not in columns:
                conn.execute(text(
                    "ALTER TABLE sessions ADD COLUMN mode VARCHAR(50) NOT NULL DEFAULT 'interview'"
                ))
                altered = True
            if columns and "persona_id" not in columns:
                conn.execute(text("ALTER TABLE sessions ADD COLUMN persona_id VARCHAR(50)"))
                altered = True
            if columns and "persona_name" not in columns:
                conn.execute(text("ALTER TABLE sessions ADD COLUMN persona_name VARCHAR(100)"))
                altered = True
            if columns and "roleplay" not in columns:
                conn.execute(text("ALTER TABLE sessions ADD COLUMN roleplay BOOLEAN NOT NULL DEFAULT 0"))
                altered = True
            if columns and "question" not in columns:
                conn.execute(text("ALTER TABLE sessions ADD COLUMN question VARCHAR(1024)"))
                altered = True
            feedback_columns = [row[1] for row in conn.execute(text("PRAGMA table_info(feedback)"))]
            if feedback_columns and "sources" not in feedback_columns:
                conn.execute(text("ALTER TABLE feedback ADD COLUMN sources JSON"))
                altered = True
            if altered:
                conn.commit()
                logger.info("Applied lightweight migration (roleplay / RAG columns).")
    except Exception as exc:  # pragma: no cover - defensive migration
        logger.warning(f"Could not run lightweight migration: {exc}")


_run_lightweight_migrations()

app = FastAPI(
    title="PresentIQ API",
    description="Multimodal presentation coaching API with signal processing, gap analysis and AI feedback.",
    version="2.0.0"
)

# CORS configuration (comma-separated env var, localhost origins for development by default)
_default_origins = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://localhost:8080"
_cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", _default_origins).split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

ALLOWED_AUDIO_EXTENSIONS = {".wav", ".webm", ".mp3", ".m4a", ".ogg", ".mp4", ".aac", ".flac"}
MAX_UPLOAD_BYTES = 60 * 1024 * 1024  # 60 MB


def get_current_user(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme),
    authorization: Optional[str] = Header(None)
) -> User:
    """Resolve the authenticated user. No silent demo fallback: every request is account-scoped."""
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_access_token(token)
    if payload is None or payload.get("sub") is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = UserRepository.get_by_email(db, email=payload["sub"])
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found or inactive",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


# ----------------- HEALTH -----------------

@app.get("/health")
def health():
    return {"status": "ok", "service": "PresentIQ API"}


# ----------------- AUTH ENDPOINTS -----------------

@app.post("/auth/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_user(user_in: UserCreate, db: Session = Depends(get_db)):
    existing = UserRepository.get_by_email(db, user_in.email)
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    hashed = get_password_hash(user_in.password)
    return UserRepository.create(db, user_in, hashed)


@app.post("/auth/login", response_model=Token)
def login_for_access_token(
    db: Session = Depends(get_db),
    form_data: OAuth2PasswordRequestForm = Depends()
):
    user = UserRepository.get_by_email(db, form_data.username)
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is inactive")
    access_token = create_access_token(data={"sub": user.email})
    return {"access_token": access_token, "token_type": "bearer"}


@app.get("/auth/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@app.patch("/auth/me", response_model=UserResponse)
def update_me(
    update_in: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if update_in.full_name is not None:
        current_user.full_name = update_in.full_name.strip() or None
    if update_in.password is not None:
        current_user.hashed_password = get_password_hash(update_in.password)
    db.commit()
    db.refresh(current_user)
    return current_user


@app.delete("/auth/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_me(
    payload: AccountDelete,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if not verify_password(payload.password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Password is incorrect")
    # Remove uploaded recordings owned by this user before deleting the account row.
    user_sessions = SessionRepository.list_by_user(db, current_user.id, limit=10000)
    for sess in user_sessions:
        audio_path = sess.audio_file_path
        for turn in roleplay_service.list_turns(db, sess.id):
            if turn.audio_file_path and os.path.exists(turn.audio_file_path):
                try:
                    os.remove(turn.audio_file_path)
                except OSError:
                    pass
        if audio_path and os.path.exists(audio_path):
            try:
                os.remove(audio_path)
            except OSError:
                pass
        cache_path = os.path.join(UPLOAD_DIR, f"{sess.id}_transcription.json")
        if os.path.exists(cache_path):
            try:
                os.remove(cache_path)
            except OSError:
                pass
    db.delete(current_user)
    db.commit()
    return


@app.get("/auth/export")
def export_my_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Download every record belonging to the signed-in account."""
    sessions = SessionRepository.list_by_user(db, current_user.id, limit=10000)
    serialized = []
    for sess in sessions:
        analysis = analyze_session(sess)
        serialized.append({
            "id": sess.id,
            "title": sess.title,
            "mode": sess.mode,
            "status": sess.status,
            "duration_seconds": sess.duration_seconds,
            "transcript_text": sess.transcript_text,
            "created_at": sess.created_at.isoformat() if sess.created_at else None,
            "metrics": {
                "eye_contact_percentage": sess.metrics.eye_contact_percentage,
                "posture_score": sess.metrics.posture_score,
                "head_stability_score": sess.metrics.head_stability_score,
                "fidget_score": sess.metrics.fidget_score,
                "pitch_variance": sess.metrics.pitch_variance,
                "pitch_label": sess.metrics.pitch_label,
                "volume_consistency": sess.metrics.volume_consistency,
                "average_wpm": sess.metrics.average_wpm,
                "filler_words_count": sess.metrics.filler_words_count,
                "pauses_count": sess.metrics.pauses_count,
            } if sess.metrics else None,
            "feedback": {
                "strengths": sess.feedback.strengths,
                "areas_to_improve": sess.feedback.areas_to_improve,
                "exercises": sess.feedback.exercises,
                "suggestions": sess.feedback.suggestions,
                "sources": getattr(sess.feedback, "sources", []) or [],
                "summary": sess.feedback.summary,
            } if sess.feedback else None,
            "analysis": analysis,
            "roleplay": bool(sess.roleplay),
            "persona_id": sess.persona_id,
            "persona_name": sess.persona_name,
            "turns": [
                roleplay_service.serialize_turn(t)
                for t in roleplay_service.list_turns(db, sess.id)
            ] if sess.roleplay else [],
            "content_scores": [
                roleplay_service.serialize_content_score(sc)
                for sc in roleplay_service.list_content_scores(db, sess.id)
            ] if sess.roleplay else [],
        })
    return {
        "exported_at": datetime.utcnow().isoformat(),
        "user": {
            "id": current_user.id,
            "email": current_user.email,
            "full_name": current_user.full_name,
            "created_at": current_user.created_at.isoformat() if current_user.created_at else None,
        },
        "sessions": serialized,
    }


# ----------------- SERIALIZATION HELPERS -----------------

def _serialize_session(
    db: Session,
    sess: SessionModel,
    user_id: str,
    include_comparison: bool = True,
) -> Dict[str, Any]:
    analysis = analyze_session(sess)
    comparison = None
    if include_comparison:
        previous = (
            db.query(SessionModel)
            .filter(
                SessionModel.user_id == user_id,
                SessionModel.created_at < sess.created_at,
            )
            .order_by(SessionModel.created_at.desc())
            .all()
        )
        previous_with_metrics = next((p for p in previous if p.metrics is not None), None)
        if previous_with_metrics is not None:
            previous_analysis = analyze_session(previous_with_metrics)
            comparison = compare_sessions(
                analysis,
                previous_analysis,
                previous_session_id=previous_with_metrics.id,
                previous_date=(
                    previous_with_metrics.created_at.isoformat()
                    if previous_with_metrics.created_at else None
                ),
            )

    turns = roleplay_service.list_turns(db, sess.id) if sess.roleplay else []
    content_scores = roleplay_service.list_content_scores(db, sess.id) if sess.roleplay else []
    content_summary = aggregate_content_scores(content_scores) if content_scores else None
    return {
        "id": sess.id,
        "user_id": sess.user_id,
        "title": sess.title,
        "mode": sess.mode or "interview",
        "persona_id": sess.persona_id,
        "persona_name": sess.persona_name,
        "roleplay": bool(sess.roleplay),
        "status": sess.status,
        "duration_seconds": sess.duration_seconds,
        "transcript_text": sess.transcript_text,
        "created_at": sess.created_at,
        "updated_at": sess.updated_at,
        "overall_score": analysis["overall_score"],
        "metrics": sess.metrics,
        "feedback": sess.feedback,
        "timeline_items": sess.timeline_items,
        "analysis": analysis,
        "comparison": comparison,
        "sources": (sess.feedback.sources if sess.feedback else []) or [],
        "turns": [roleplay_service.serialize_turn(t) for t in turns],
        "content_scores": [roleplay_service.serialize_content_score(sc) for sc in content_scores],
        "content_summary": content_summary,
    }


# ----------------- SESSION ENDPOINTS -----------------

@app.post("/session", response_model=SessionResponse)
def create_session(
    session_in: SessionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    logger.info(f"Creating session for user {current_user.email}")
    persona = None
    if session_in.persona_id:
        persona = get_persona(session_in.persona_id)
        if not persona:
            raise HTTPException(status_code=404, detail="Persona not found")
        session_in.mode = "roleplay"
        if not session_in.title.strip():
            session_in.title = f"Roleplay with {persona['name']}"

    created = SessionRepository.create(db, current_user.id, session_in)
    if persona:
        created.roleplay = True
        created.persona_id = persona["id"]
        created.persona_name = persona["name"]
        created.mode = "roleplay"
        db.commit()
        db.refresh(created)
        roleplay_service.create_opening_turn(db, created, persona)

    return {
        "id": created.id,
        "user_id": created.user_id,
        "title": created.title,
        "mode": created.mode,
        "persona_id": created.persona_id,
        "persona_name": created.persona_name,
        "roleplay": bool(created.roleplay),
        "status": created.status,
        "duration_seconds": created.duration_seconds,
        "transcript_text": created.transcript_text,
        "created_at": created.created_at,
        "updated_at": created.updated_at,
        "overall_score": 0,
    }


@app.get("/session", response_model=List[SessionDetailResponse])
def list_sessions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    logger.info(f"Listing sessions for user {current_user.email}")
    sessions = SessionRepository.list_by_user(db, current_user.id)
    return [_serialize_session(db, s, current_user.id, include_comparison=False) for s in sessions]


@app.get("/session/{id}", response_model=SessionDetailResponse)
def get_session_details(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return _serialize_session(db, session, current_user.id, include_comparison=True)


@app.get("/session/{id}/analysis")
def get_session_analysis(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    data = _serialize_session(db, session, current_user.id, include_comparison=True)
    return {
        "session_id": id,
        "analysis": data["analysis"],
        "comparison": data["comparison"],
    }


# ----------------- ROLEPLAY ENDPOINTS -----------------

@app.get("/personas", response_model=List[PersonaResponse])
def get_personas(current_user: User = Depends(get_current_user)):
    return list_personas()


@app.get("/session/{id}/turns", response_model=List[TurnResponse])
def get_session_turns(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if not session.roleplay:
        raise HTTPException(status_code=400, detail="This session is not a roleplay session")
    return [roleplay_service.serialize_turn(t) for t in roleplay_service.list_turns(db, id)]


@app.post("/session/{id}/turn", response_model=TurnSubmitResponse)
async def submit_roleplay_turn(
    id: str,
    file: Optional[UploadFile] = File(None),
    visual_metrics: str = Form("{}"),
    start_seconds: float = Form(0.0),
    text: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if not session.roleplay:
        raise HTTPException(status_code=400, detail="This session is not a roleplay session")
    persona = get_persona(session.persona_id or "")
    if not persona:
        raise HTTPException(status_code=400, detail="Unknown persona")

    try:
        parsed_visual = json.loads(visual_metrics or "{}")
        if not isinstance(parsed_visual, dict):
            parsed_visual = {}
    except Exception:
        parsed_visual = {}

    try:
        result = roleplay_service.submit_user_turn(
            db=db,
            session=session,
            persona=persona,
            audio=file,
            text=text,
            visual_metrics=parsed_visual,
            start_seconds=start_seconds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return result


@app.post("/session/{id}/complete", response_model=CompleteSessionResponse)
def complete_roleplay_session(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if not session.roleplay:
        raise HTTPException(status_code=400, detail="This session is not a roleplay session")
    persona = get_persona(session.persona_id or "")
    if not persona:
        raise HTTPException(status_code=400, detail="Unknown persona")
    try:
        session = roleplay_service.end_session_early(db, session, persona)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    scores = roleplay_service.list_content_scores(db, session.id)
    analysis = analyze_session(session)
    return {
        "id": session.id,
        "status": session.status,
        "overall_score": analysis["overall_score"],
        "user_turns": len([t for t in roleplay_service.list_turns(db, session.id) if t.role == "user"]),
        "content_summary": aggregate_content_scores(scores) if scores else None,
    }


@app.get("/session/{id}/chat", response_model=List[ChatMessageResponse])
def get_session_chat(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return roleplay_service.list_chat_messages(db, id)


@app.post("/session/{id}/chat", response_model=ChatResponse)
def chat_with_coach(
    id: str,
    payload: ChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    turns = roleplay_service.list_turns(db, id)
    if not turns:
        raise HTTPException(status_code=400, detail="This session has no transcript to discuss yet")
    result = roleplay_service.build_chat_response(db, session, payload.message)
    return result


@app.delete("/session/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    audio_path = session.audio_file_path
    turn_audio_paths = [
        t.audio_file_path for t in roleplay_service.list_turns(db, id) if t.audio_file_path
    ]
    success = SessionRepository.delete(db, id, current_user.id)
    if not success:
        raise HTTPException(status_code=404, detail="Session not found")
    for path in turn_audio_paths + ([audio_path] if audio_path else []):
        if path and os.path.exists(path):
            try:
                os.remove(path)
            except OSError:
                pass
    cache_path = os.path.join(UPLOAD_DIR, f"{id}_transcription.json")
    if os.path.exists(cache_path):
        try:
            os.remove(cache_path)
        except OSError:
            pass
    return


# ----------------- MULTIMODAL PIPELINE ENDPOINTS -----------------

@app.post("/session/{id}/upload-audio", response_model=SessionResponse)
async def upload_audio(
    id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    file_extension = os.path.splitext(file.filename or "")[1].lower()
    if file_extension not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format. Allowed: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}",
        )

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio file is too large (max 60 MB)")

    safe_filename = f"{id}{file_extension}"
    dest_path = os.path.join(UPLOAD_DIR, safe_filename)

    try:
        with open(dest_path, "wb") as buffer:
            buffer.write(content)
        logger.info(f"Saved audio file to {dest_path} ({len(content)} bytes)")
    except Exception as e:
        logger.error(f"Failed to save audio file: {e}")
        raise HTTPException(status_code=500, detail="Could not save audio file")

    updated = SessionRepository.update_audio_and_transcript(db, id, dest_path, session.transcript_text or "")
    SessionRepository.update_status(db, id, "uploaded")
    return {
        "id": updated.id,
        "user_id": updated.user_id,
        "title": updated.title,
        "mode": updated.mode,
        "status": "uploaded",
        "duration_seconds": updated.duration_seconds,
        "transcript_text": updated.transcript_text,
        "created_at": updated.created_at,
        "updated_at": updated.updated_at,
        "overall_score": analyze_session(updated)["overall_score"],
    }


@app.post("/session/{id}/transcribe", response_model=SessionResponse)
def transcribe_session(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if not session.audio_file_path or not os.path.exists(session.audio_file_path):
        # If no audio file, we will run mock transcription
        logger.warning(f"No audio file path found for session {id}. Running mock transcription.")
        audio_path = "mock.wav"
    else:
        audio_path = session.audio_file_path

    SessionRepository.update_status(db, id, "transcribing")

    # Run transcription service
    transcriber = TranscriptionService()
    transcription_result = transcriber.transcribe(audio_path)

    # Save transcription details (words, etc) to a local JSON cache
    cache_path = os.path.join(UPLOAD_DIR, f"{id}_transcription.json")
    with open(cache_path, "w") as f:
        json.dump(transcription_result, f, indent=2)

    is_mock = bool(transcription_result.get("is_mock"))
    transcript_text = "" if is_mock else transcription_result.get("text", "")
    duration = int(transcription_result.get("duration", 0))

    session.transcript_text = transcript_text
    if duration > 0:
        session.duration_seconds = duration
    session.status = "transcribing"
    db.commit()
    db.refresh(session)

    return {
        "id": session.id,
        "user_id": session.user_id,
        "title": session.title,
        "mode": session.mode,
        "status": session.status,
        "duration_seconds": session.duration_seconds,
        "transcript_text": session.transcript_text,
        "created_at": session.created_at,
        "updated_at": session.updated_at,
        "overall_score": analyze_session(session)["overall_score"],
    }


@app.post("/session/{id}/analyze-metrics", response_model=MetricsResponse)
def analyze_metrics(
    id: str,
    visual_metrics: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    audio_path = session.audio_file_path

    # 1. Run signal processing (pitch + volume)
    if audio_path and os.path.exists(audio_path):
        audio_metrics = SignalProcessingService.analyze_audio(audio_path)
    else:
        logger.warning("No audio file found for signal processing. Running fallback mock.")
        audio_metrics = SignalProcessingService.analyze_audio("mock.wav")

    # 2. Run speech analytics (WPM, fillers, pauses) from cached transcription.
    # If transcription was not real (missing audio or model failure), speech
    # signals are marked as not measured instead of scoring fabricated words.
    cache_path = os.path.join(UPLOAD_DIR, f"{id}_transcription.json")
    trans_data = {}
    if os.path.exists(cache_path):
        with open(cache_path, "r") as f:
            trans_data = json.load(f)

    if trans_data and not trans_data.get("is_mock"):
        words = trans_data.get("words", [])
        duration = trans_data.get("duration", session.duration_seconds or 0.0)
        speech_metrics = SpeechMetricsService.analyze_speech(words, duration)
    else:
        logger.warning(f"No real transcription available for session {id}; speech signals marked not measured.")
        speech_metrics = {
            "average_wpm": -1.0,
            "filler_words_count": -1.0,
            "pauses_count": -1.0,
            "pauses_list": [],
        }

    # 3. Fuse visual (from frontend client), acoustic, and speech metrics
    fused = MetricFusionAgent.fuse_metrics(
        video_metrics=visual_metrics,
        audio_metrics=audio_metrics,
        speech_metrics=speech_metrics
    )

    # Save metrics to DB
    saved_metrics = SessionRepository.save_metrics(db, id, fused)
    SessionRepository.update_status(db, id, "analyzing")
    return saved_metrics


@app.post("/session/{id}/generate-feedback", response_model=FeedbackResponse)
def generate_feedback(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = SessionRepository.get_by_id(db, id, current_user.id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if not session.metrics:
        raise HTTPException(status_code=400, detail="Metrics must be analyzed before generating feedback")

    # 1. Generate coaching feedback
    coach = CoachingAgent()
    feedback = coach.generate_feedback(session.metrics, session.transcript_text or "")
    saved_feedback = SessionRepository.save_feedback(db, id, feedback)

    # 2. Build timeline
    cache_path = os.path.join(UPLOAD_DIR, f"{id}_transcription.json")
    words = []
    if os.path.exists(cache_path):
        with open(cache_path, "r") as f:
            trans_data = json.load(f)
        if not trans_data.get("is_mock"):
            words = trans_data.get("words", [])

    duration = session.duration_seconds or 0.0
    speech_info = SpeechMetricsService.analyze_speech(words, duration)
    pauses_list = speech_info.get("pauses_list", [])

    timeline_items = TimelineBuilderService.build_timeline(
        words=words,
        pauses=pauses_list,
        pitch_label=session.metrics.pitch_label
    )
    SessionRepository.save_timeline(db, id, timeline_items)

    SessionRepository.update_status(db, id, "feedback_ready")
    return saved_feedback


# ----------------- ANALYTICS & TRENDS -----------------

@app.get("/analytics")
def get_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    logger.info(f"Retrieving analytics trend report for user {current_user.email}")
    sessions = SessionRepository.list_by_user(db, current_user.id)
    trends = TrendAnalysisAgent.analyze_trends(sessions)
    progress = build_progress_report(sessions)
    return {
        **trends,
        "progress": progress,
        "progress_summary": progress.get("summary"),
    }



# ----------------- RAG KNOWLEDGE Q&A (optional) -----------------

class AskRequest(BaseModel):
    question: str
    metrics: Optional[Dict[str, Any]] = None


class AskResponse(BaseModel):
    answer: str
    sources: List[str]
    chunks_used: int


def _extract_rag_sources(context: str, metrics: Optional[Dict[str, Any]]) -> List[str]:
    source_map = {
        "filler": "filler_words_research",
        "wpm": "wpm_norms",
        "words per minute": "wpm_norms",
        "pitch": "speech_coaching",
        "volume": "speech_coaching",
        "breathing": "speech_coaching",
        "posture": "posture_eye_contact",
        "eye contact": "posture_eye_contact",
        "gesture": "body_language",
        "head": "body_language",
        "mirror": "body_language",
    }
    context_lower = (context or "").lower()
    found = {source for keyword, source in source_map.items() if keyword in context_lower}
    return sorted(found) if found else (["speech_coaching"] if context else [])


@app.post("/api/v1/ask", response_model=AskResponse)
def ask_coach(
    body: AskRequest,
    current_user: User = Depends(get_current_user),
):
    """Free-form coaching Q&A grounded in the local RAG knowledge base.

    If `metrics` are provided, weak areas drive retrieval; otherwise a direct
    semantic search is used. Without ChromaDB / embedding model availability
    the endpoint degrades gracefully with an explanatory message.
    """
    logger.info(f"[Ask] '{body.question[:60]}' — user {current_user.email}")
    try:
        try:
            from backend.rag.indexer import build_index, get_collection
            from backend.rag.retriever import pull_relevant_chunks
        except Exception:
            from rag.indexer import build_index, get_collection
            from rag.retriever import pull_relevant_chunks

        # Idempotent: builds the vector store on first use if needed.
        try:
            build_index()
        except Exception as index_exc:
            logger.warning(f"[Ask] Could not build RAG index: {index_exc}")
            raise RuntimeError("RAG index unavailable") from index_exc

        if body.metrics:
            chunks = pull_relevant_chunks(body.metrics, n_results=6)
        else:
            collection = get_collection()
            count = collection.count()
            if count == 0:
                chunks = []
            else:
                result = collection.query(
                    query_texts=[body.question],
                    n_results=min(6, count),
                    include=["documents"],
                )
                chunks = result["documents"][0] if result and result.get("documents") else []
    except Exception as exc:
        logger.warning(f"[Ask] RAG retrieval unavailable: {exc}")
        return AskResponse(
            answer=(
                "The coaching knowledge base (RAG) is not available in this environment. "
                "Install the chromadb / sentence-transformers dependencies and retry, or use the session coach chat."
            ),
            sources=[],
            chunks_used=0,
        )

    if not chunks:
        return AskResponse(
            answer="I don't have specific knowledge on that topic yet. Try asking about filler words, speaking pace, posture, eye contact, or vocal variety.",
            sources=[],
            chunks_used=0,
        )

    context = "\n\n---\n\n".join(chunks)
    sources_list = _extract_rag_sources(context, body.metrics)

    llm = get_llm_client()
    if llm.available:
        try:
            answer = llm.complete_text(
                "You are a presentation coach. Answer the question using only the provided knowledge. "
                "Be specific and practical. Cite technique names and numbers where available.",
                f"KNOWLEDGE:\n{context}\n\nQUESTION: {body.question}",
                temperature=0.3,
                max_tokens=600,
            )
            return AskResponse(answer=answer, sources=sources_list, chunks_used=len(chunks))
        except Exception as exc:
            logger.error(f"[Ask] LLM call failed: {exc}")

    return AskResponse(
        answer="(No LLM provider configured — showing retrieved coaching knowledge)\n\n" + context[:800],
        sources=sources_list,
        chunks_used=len(chunks),
    )
