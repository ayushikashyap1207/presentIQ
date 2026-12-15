from pydantic import BaseModel
from typing import Any, Dict, List, Optional
from datetime import datetime
from .metrics import MetricsResponse
from .feedback import FeedbackResponse
from .timeline import TimelineResponse
from .roleplay import ContentScoreResponse, TurnResponse


class SessionBase(BaseModel):
    title: str
    duration_seconds: int = 0


class SessionCreate(SessionBase):
    mode: str = "interview"  # interview, technical, presentation, elevator, roleplay
    persona_id: Optional[str] = None


class SessionResponse(SessionBase):
    id: str
    user_id: str
    mode: str = "interview"
    persona_id: Optional[str] = None
    persona_name: Optional[str] = None
    roleplay: bool = False
    sources: List[str] = []
    status: str
    transcript_text: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    overall_score: int = 0

    class Config:
        from_attributes = True


class SessionDetailResponse(SessionResponse):
    metrics: Optional[MetricsResponse] = None
    feedback: Optional[FeedbackResponse] = None
    timeline_items: List[TimelineResponse] = []
    analysis: Optional[Dict[str, Any]] = None
    comparison: Optional[Dict[str, Any]] = None
    turns: List[TurnResponse] = []
    content_scores: List[ContentScoreResponse] = []
    content_summary: Optional[Dict[str, Any]] = None

    class Config:
        from_attributes = True
