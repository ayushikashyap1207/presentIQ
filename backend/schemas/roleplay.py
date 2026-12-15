from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional
from datetime import datetime


class PersonaRubricDimension(BaseModel):
    key: str
    label: str
    description: str


class PersonaResponse(BaseModel):
    id: str
    name: str
    role: str
    accent: str = "primary"
    description: str
    goal: str
    opening_question: str
    max_turns: int
    rubric: List[PersonaRubricDimension]


class TurnResponse(BaseModel):
    id: str
    session_id: str
    turn_index: int
    role: str
    text: str
    transcript: Optional[str] = None
    start_seconds: float = 0.0
    duration_seconds: float = 0.0
    metrics: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime

    class Config:
        from_attributes = True


class ContentScoreResponse(BaseModel):
    id: str
    session_id: str
    turn_id: Optional[str] = None
    dimension: str
    dimension_label: str
    score: float
    evidence_quote: Optional[str] = None
    rationale: Optional[str] = None
    model: Optional[str] = None
    prompt_version: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class TurnSubmitResponse(BaseModel):
    answer_turn: TurnResponse
    next_turn: TurnResponse
    content_scores: List[ContentScoreResponse] = Field(default_factory=list)
    is_complete: bool
    user_turns: int
    max_turns: int
    session_status: str


class CompleteSessionResponse(BaseModel):
    id: str
    status: str
    overall_score: int = 0
    user_turns: int = 0
    content_summary: Optional[Dict[str, Any]] = None


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


class ChatCitation(BaseModel):
    turn_index: int = 0
    start: float = 0.0
    end: float = 0.0
    quote: str = ""


class ChatResponse(BaseModel):
    answer: str
    citations: List[ChatCitation] = Field(default_factory=list)
    model: Optional[str] = None


class ChatMessageResponse(BaseModel):
    id: str
    session_id: str
    role: str
    content: str
    citations: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime

    class Config:
        from_attributes = True
