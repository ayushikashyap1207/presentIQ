"""Persona dialogue agent for the roleplay loop."""
import re
from typing import Any, Dict, List

from services.llm import LLMUnavailable, get_llm_client
from utils.logger import get_logger

logger = get_logger(__name__)

STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "for", "with",
    "is", "was", "were", "are", "be", "been", "being", "it", "this", "that",
    "i", "we", "you", "they", "he", "she", "my", "our", "your", "their",
    "as", "at", "by", "from", "so", "if", "then", "than", "when", "what",
    "how", "why", "which", "who", "not", "no", "yes", "just", "really",
    "very", "quite", "about", "into", "over", "after", "before", "also",
}


def _key_phrase(answer: str) -> str:
    sentences = re.split(r"(?<=[.!?])\s+", (answer or "").strip())
    candidate = max(sentences, key=lambda s: len(s.split())) if sentences else answer
    numbers = re.findall(r"[^.]*[\d%$][^.]*", candidate)
    if numbers:
        candidate = numbers[0]
    words = re.findall(r"[A-Za-z][A-Za-z0-9'’-]+", candidate)
    useful = [w for w in words if w.lower() not in STOPWORDS and len(w) > 3]
    if useful:
        return " ".join(useful[:4])
    return (candidate or answer or "your answer").strip()[:80]


def _history(turns: List[Any], limit: int = 12) -> str:
    recent = turns[-limit:]
    lines = []
    for t in recent:
        role = getattr(t, "role", "user")
        text = (getattr(t, "text", "") or "")[:700]
        lines.append(f"{'Interviewer' if role == 'persona' else 'Candidate'}: {text}")
    return "\n".join(lines)


def _fallback_question(persona: Dict[str, Any], question_number: int, last_answer: str) -> str:
    phrase = _key_phrase(last_answer)
    persona_id = persona.get("id")
    if persona_id == "skeptical_client":
        templates = [
            f"You said “{phrase}”. What evidence would convince a skeptical buyer like me?",
            f"Let's test “{phrase}”. What does it cost me compared with what I have today?",
            f"If I only remember one thing about “{phrase}”, what should it be — and why?",
            f"What happens to “{phrase}” if my team doesn't adopt it the way you expect?",
        ]
    elif persona_id == "feedback_conversation":
        templates = [
            f"You mentioned “{phrase}”. What exactly do you want me to do differently next time?",
            f"Help me understand how “{phrase}” affects the team, not just the deadline.",
            f"What support can you commit to, and what should I own after this conversation?",
            f"How will we know that “{phrase}” has actually changed in a month?",
        ]
    else:
        templates = [
            f"You mentioned “{phrase}”. What was the measurable outcome, and what did you personally own?",
            f"Let's stay with “{phrase}”. What was the hardest trade-off you had to make?",
            f"What would you do differently if you had to run “{phrase}” again tomorrow?",
            f"Who disagreed with “{phrase}”, and how did you handle that?",
        ]
    return templates[(question_number - 1) % len(templates)]


def generate_next_question(
    persona: Dict[str, Any],
    turns: List[Any],
    last_answer: str,
    question_number: int,
) -> Dict[str, Any]:
    """Return {'reply': str, 'model': str} for the next persona turn."""
    if not last_answer.strip():
        return {
            "reply": "I didn't catch an answer. Could you respond to the question?",
            "model": "rule-fallback",
        }

    llm = get_llm_client()
    if llm.available:
        system = persona["system_prompt"] + """
Output JSON only:
{"reply": "one in-character follow-up question"}
The reply must refer to at least one concrete detail from the candidate's last answer.
"""
        user = f"""Conversation so far:
{_history(turns)}

Persona goal: {persona['goal']}
Candidate's last answer:
\"\"\"{last_answer[:4000]}\"\"\"

Write the next turn. Exactly one question. Maximum 60 words. Do not evaluate or give advice.
Return JSON only."""
        try:
            data = llm.complete_json(system, user, temperature=0.6, max_tokens=220)
            reply = str(data.get("reply") or "").strip()
            if reply:
                # Keep the output to a single question.
                if reply.count("?") > 1:
                    reply = reply[: reply.index("?") + 1]
                if not reply.endswith("?"):
                    reply = reply.rstrip(".") + "?"
                return {"reply": reply[:600], "model": llm.model_label()}
        except (LLMUnavailable, Exception) as exc:
            logger.warning(f"Dialogue agent fell back to rules: {exc}")

    return {
        "reply": _fallback_question(persona, question_number, last_answer),
        "model": "rule-fallback",
    }


def closing_message(persona: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "reply": persona.get("closing_line", "Thank you — the assessment will now summarise the conversation."),
        "model": "rule-fallback",
    }
