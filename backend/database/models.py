import uuid
from datetime import datetime
from sqlalchemy import Column, String, Integer, Float, ForeignKey, DateTime, Boolean, JSON, Enum, Text
from sqlalchemy.orm import relationship
from .connection import Base

def generate_uuid():
    return str(uuid.uuid4())

class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")

class Session(Base):
    __tablename__ = "sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(255), nullable=False)
    mode = Column(String(50), default="interview", nullable=False)
    persona_id = Column(String(50), nullable=True)
    persona_name = Column(String(100), nullable=True)
    roleplay = Column(Boolean, default=False, nullable=False)
    status = Column(
        Enum("created", "uploaded", "transcribing", "analyzing", "feedback_ready", name="session_status"),
        default="created",
        nullable=False
    )
    audio_file_path = Column(String(1024), nullable=True)
    duration_seconds = Column(Integer, default=0)
    transcript_text = Column(String, nullable=True)
    question = Column(String(1024), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="sessions")
    metrics = relationship("Metrics", uselist=False, back_populates="session", cascade="all, delete-orphan")
    feedback = relationship("Feedback", uselist=False, back_populates="session", cascade="all, delete-orphan")
    timeline_items = relationship("Timeline", back_populates="session", cascade="all, delete-orphan")
    turns = relationship("Turn", back_populates="session", cascade="all, delete-orphan", order_by="Turn.turn_index")
    content_scores = relationship("ContentScore", back_populates="session", cascade="all, delete-orphan")
    chat_messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")

class Metrics(Base):
    __tablename__ = "metrics"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), unique=True, nullable=False)
    
    # Video metrics
    eye_contact_percentage = Column(Float, default=0.0)
    posture_score = Column(Float, default=0.0)
    head_stability_score = Column(Float, default=0.0)
    fidget_score = Column(Float, default=0.0)

    # Audio/Speech metrics
    pitch_variance = Column(Float, default=0.0)
    pitch_label = Column(String(50), default="Medium")
    volume_consistency = Column(Float, default=0.0)
    average_wpm = Column(Float, default=0.0)
    filler_words_count = Column(Integer, default=0)
    pauses_count = Column(Integer, default=0)
    
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    session = relationship("Session", back_populates="metrics")

class Feedback(Base):
    __tablename__ = "feedback"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), unique=True, nullable=False)
    
    strengths = Column(JSON, default=list)  # JSON list of strings
    areas_to_improve = Column(JSON, default=list)  # JSON list of strings
    exercises = Column(JSON, default=list)  # JSON list of strings
    suggestions = Column(JSON, default=list)  # JSON list of strings
    sources = Column(JSON, default=list)  # RAG knowledge source filenames used
    summary = Column(String, nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    session = relationship("Session", back_populates="feedback")

class Timeline(Base):
    __tablename__ = "timeline"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False)
    
    start_seconds = Column(Float, nullable=False)
    end_seconds = Column(Float, nullable=False)
    observation = Column(String(1024), nullable=False)
    category = Column(String(50), nullable=False)  # pace, pause, filler, pitch

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    session = relationship("Session", back_populates="timeline_items")


class Turn(Base):
    __tablename__ = "turns"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    turn_index = Column(Integer, nullable=False)
    role = Column(String(20), nullable=False)  # persona | user
    text = Column(Text, nullable=False)
    transcript = Column(Text, nullable=True)
    audio_file_path = Column(String(1024), nullable=True)
    start_seconds = Column(Float, default=0.0)
    duration_seconds = Column(Float, default=0.0)
    words_json = Column(JSON, default=list)
    metrics_json = Column(JSON, default=dict)
    created_at = Column(DateTime, default=datetime.utcnow)

    session = relationship("Session", back_populates="turns")
    content_scores = relationship("ContentScore", back_populates="turn", cascade="all, delete-orphan")


class ContentScore(Base):
    __tablename__ = "content_scores"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    turn_id = Column(String(36), ForeignKey("turns.id", ondelete="CASCADE"), nullable=True, index=True)
    dimension = Column(String(50), nullable=False)
    dimension_label = Column(String(100), nullable=False)
    score = Column(Float, nullable=False)
    evidence_quote = Column(Text, nullable=True)
    rationale = Column(Text, nullable=True)
    model = Column(String(100), nullable=True)
    prompt_version = Column(String(50), default="content-v1")
    created_at = Column(DateTime, default=datetime.utcnow)

    session = relationship("Session", back_populates="content_scores")
    turn = relationship("Turn", back_populates="content_scores")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # user | coach
    content = Column(Text, nullable=False)
    citations = Column(JSON, default=list)
    created_at = Column(DateTime, default=datetime.utcnow)

    session = relationship("Session", back_populates="chat_messages")
