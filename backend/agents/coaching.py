import json
from schemas.metrics import MetricsBase
from schemas.feedback import FeedbackBase
from services.llm import LLMUnavailable, get_llm_client
from utils.logger import get_logger

logger = get_logger(__name__)

def _retrieve_rag_context(metrics_dict: dict):
    """Best-effort RAG retrieval from the local coaching knowledge base.

    RAG is optional: if ChromaDB / its embedding model is unavailable the
    coaching agent works exactly as before and returns no sources.
    """
    try:
        try:
            from backend.rag.retriever import (
                PULL_RULES, identify_weak_areas, pull_relevant_chunks,
            )
        except Exception:
            from rag.retriever import (
                PULL_RULES, identify_weak_areas, pull_relevant_chunks,
            )
        chunks = pull_relevant_chunks(metrics_dict, n_results=6)
        weak = identify_weak_areas(metrics_dict)
        sources = sorted({f"{PULL_RULES[area][0]}.md" for area in weak if area in PULL_RULES})
        if chunks and not sources:
            sources = ["speech_coaching.md"]
        return chunks, sources
    except Exception as exc:
        logger.info(f"RAG retrieval skipped: {exc}")
        return [], []


COACHING_SYSTEM_PROMPT = """
You are a senior communication coach and public speaking advisor.
Your job is to analyze structured speech and physical metrics and generate professional, actionable, and objective feedback.
When coaching knowledge is provided, ground your suggestions in named techniques from it.

CRITICAL ETHICAL GUARDRAILS:
1. NEVER attempt to infer the speaker's emotional state, confidence level, personality traits, trustworthiness, or mental health.
2. Only analyze and reference observable, measurable physical metrics (eye contact, posture, head stability, fidgeting, WPM, filler word count, pitch variance, volume consistency).
3. Do not make pseudoscientific statements. All suggestions must be grounded in direct behavioral exercises.

You must output a raw JSON object with the following fields:
{
  "strengths": ["list of 2-3 specific positive observations"],
  "areas_to_improve": ["list of 2-3 specific behavioral areas for improvement"],
  "exercises": ["list of 2 specific physical/vocal exercises to practice"],
  "suggestions": ["list of 2-3 concrete tips for their next rehearsal"],
  "summary": "A concise, encouraging, and objective 2-3 sentence summary of the session."
}
"""

class CoachingAgent:
    def __init__(self):
        self.llm = get_llm_client()

    def generate_feedback(self, metrics: MetricsBase, transcript: str) -> FeedbackBase:
        """Use the configured LLM provider, falling back to deterministic templates."""
        if self.llm.available:
            try:
                return self._generate_gpt_feedback(metrics, transcript)
            except Exception as e:
                logger.error(f"LLM feedback generation failed: {e}. Falling back to template feedback.")
                return self._generate_template_feedback(metrics)
        logger.info("No LLM configured. Generating template-based feedback.")
        return self._generate_template_feedback(metrics)

    def _generate_gpt_feedback(self, metrics: MetricsBase, transcript: str) -> FeedbackBase:
        metrics_dict = metrics.model_dump()
        chunks, sources = _retrieve_rag_context(metrics_dict)
        knowledge_block = ""
        if chunks:
            context = "\n\n---\n\n".join(chunks)
            knowledge_block = f"""
        COACHING KNOWLEDGE (ground your feedback in this research when relevant):
        {context}
        """
        user_message = f"""
        Analyze the following session metrics and transcript.
        {knowledge_block}
        Metrics:
        {json.dumps(metrics_dict, indent=2)}

        Transcript snippet:
        "{transcript[:1500]}"
        """
        data = self.llm.complete_json(
            COACHING_SYSTEM_PROMPT,
            user_message,
            temperature=0.5,
            max_tokens=1200,
        )

        exercises = data.get("exercises", [])
        if isinstance(exercises, str):
            exercises = [exercises]
        return FeedbackBase(
            strengths=data.get("strengths", []) or [],
            areas_to_improve=data.get("areas_to_improve", []) or [],
            exercises=exercises or [],
            suggestions=data.get("suggestions", []) or [],
            sources=sources,
            summary=data.get("summary", "") or "",
        )

    def _generate_template_feedback(self, metrics: MetricsBase) -> FeedbackBase:
        """Offline template-based fallback feedback matching the exact rules."""
        strengths = []
        improvements = []
        exercises = []
        suggestions = []

        # Eye contact evaluation (only when actually measured; negative = not measured)
        if metrics.eye_contact_percentage >= 0:
            if metrics.eye_contact_percentage >= 70:
                strengths.append(f"Maintained steady eye contact with the camera ({round(metrics.eye_contact_percentage)}% of the time).")
            else:
                improvements.append(f"Eye contact was below target ({round(metrics.eye_contact_percentage)}%). Return your gaze to the lens at each new point.")
                exercises.append("The Lens Focus exercise: Place a small colored sticker next to your camera lens and focus on it during key statements.")

        # Posture evaluation
        if metrics.posture_score >= 0:
            if metrics.posture_score >= 80:
                strengths.append("Excellent upright physical posture was maintained throughout the session.")
            else:
                improvements.append(f"Posture scored {round(metrics.posture_score)}/100. Keep shoulders level and avoid leaning to one side.")
                exercises.append("Upright breathing posture: Sit straight with shoulders back and take three deep diaphragmatic breaths before speaking.")

        # Speaking pace evaluation
        if metrics.average_wpm >= 0:
            if metrics.average_wpm > 160:
                improvements.append(f"Speaking pace is fast ({round(metrics.average_wpm)} WPM). Aim for 120-160 WPM.")
                exercises.append("The Pacing Metronome: Practice speaking a short paragraph at a deliberate 130 WPM speed.")
                suggestions.append("Consciously insert a full 2-second pause after completing each major thought.")
            elif metrics.average_wpm < 120:
                improvements.append(f"Speaking pace is slow ({round(metrics.average_wpm)} WPM). Aim for 120-160 WPM to keep momentum.")
                suggestions.append("Try slightly increasing speech speed when presenting general introductory facts.")
            else:
                strengths.append(f"Maintained an optimal conversational speaking pace ({round(metrics.average_wpm)} WPM).")

        # Filler words evaluation
        if metrics.filler_words_count >= 0:
            if metrics.filler_words_count > 5:
                improvements.append(f"High count of filler words ({round(metrics.filler_words_count)} instances of um, uh, like).")
                exercises.append("The Silent Replacement: Practice saying a sentence, and when you feel a filler word coming, close your mouth and pause silently.")
                suggestions.append("Rehearse key transitions so you can state them smoothly without thinking pauses.")
            else:
                strengths.append(f"Excellent vocabulary control with minimal filler words ({round(metrics.filler_words_count)} total).")

        # Default fallback items if lists are empty
        if not strengths:
            strengths = ["Visual stability was consistent", "Steady vocal consistency"]
        if not improvements:
            improvements = ["Refine transition timing", "Add structured 1s pauses at key sections"]
        if not exercises:
            exercises = ["Vocal scale hums: Hum up and down the pitch scale to increase conversational range."]
        if not suggestions:
            suggestions = ["Incorporate short pauses between lists", "Align camera at eye level"]

        measured_parts = []
        if metrics.average_wpm >= 0:
            measured_parts.append(f"speaking pace of {round(metrics.average_wpm)} WPM")
        if metrics.filler_words_count >= 0:
            measured_parts.append(f"{round(metrics.filler_words_count)} filler words")
        if metrics.posture_score >= 0:
            measured_parts.append(f"posture score {round(metrics.posture_score)}/100")
        if metrics.eye_contact_percentage >= 0:
            measured_parts.append(f"camera eye contact {round(metrics.eye_contact_percentage)}%")
        if measured_parts:
            summary = "This session measured " + ", ".join(measured_parts) + "."
        else:
            summary = "Not enough signals were measured in this session to generate a summary yet."

        return FeedbackBase(
            strengths=strengths[:3],
            areas_to_improve=improvements[:3],
            exercises=exercises[:2],
            suggestions=suggestions[:3],
            summary=summary
        )
