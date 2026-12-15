"""Small provider-agnostic LLM wrapper.

Supports OpenAI and Groq through the OpenAI-compatible API. Every caller gets a
JSON object back and is responsible for validating it. When no key is
configured (or the API fails), agents fall back to deterministic logic.
"""
import json
import os
from functools import lru_cache
from typing import Any, Dict, Optional

from utils.logger import get_logger

logger = get_logger(__name__)


class LLMUnavailable(Exception):
    pass


class LLMClient:
    def __init__(self) -> None:
        self.provider = (os.getenv("LLM_PROVIDER") or "").lower().strip()
        self.model = os.getenv("LLM_MODEL")
        self.client = None
        self.last_error: Optional[str] = None

        openai_key = os.getenv("OPENAI_API_KEY")
        groq_key = os.getenv("GROQ_API_KEY")

        if not self.provider:
            if groq_key:
                self.provider = "groq"
            elif openai_key:
                self.provider = "openai"
            else:
                self.provider = "none"

        if self.provider == "groq" and groq_key:
            try:
                from openai import OpenAI
                self.client = OpenAI(
                    api_key=groq_key,
                    base_url="https://api.groq.com/openai/v1",
                    timeout=25.0,
                )
                self.model = self.model or "llama-3.1-8b-instant"
            except Exception as exc:  # pragma: no cover - depends on env
                self.last_error = str(exc)
        elif self.provider == "openai" and openai_key:
            try:
                from openai import OpenAI
                self.client = OpenAI(api_key=openai_key, timeout=25.0)
                self.model = self.model or "gpt-4o-mini"
            except Exception as exc:  # pragma: no cover - depends on env
                self.last_error = str(exc)
        elif self.provider not in ("none", ""):
            self.last_error = f"Unknown or unconfigured LLM provider: {self.provider}"

        if self.client is None:
            logger.info("No usable LLM provider configured; agents will use deterministic fallbacks.")
            self.provider = "none"

    @property
    def available(self) -> bool:
        return self.client is not None

    def model_label(self) -> str:
        return f"{self.provider}:{self.model}" if self.available else "rule-fallback"

    def complete_json(
        self,
        system: str,
        user: str,
        temperature: float = 0.4,
        max_tokens: int = 1400,
        retries: int = 2,
    ) -> Dict[str, Any]:
        if not self.client:
            raise LLMUnavailable(self.last_error or "No LLM API key is configured.")

        last_exc: Optional[Exception] = None
        for attempt in range(retries + 1):
            try:
                response = self.client.chat.completions.create(
                    model=self.model,
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                    response_format={"type": "json_object"},
                    temperature=temperature,
                    max_tokens=max_tokens,
                )
                content = response.choices[0].message.content or "{}"
                parsed = json.loads(content)
                if not isinstance(parsed, dict):
                    raise ValueError("LLM response was not a JSON object")
                return parsed
            except Exception as exc:  # pragma: no cover - network/provider
                last_exc = exc
                logger.warning(f"LLM call failed (attempt {attempt + 1}): {exc}")
        raise LLMUnavailable(str(last_exc) if last_exc else "LLM call failed")


    def complete_text(
        self,
        system: str,
        user: str,
        temperature: float = 0.3,
        max_tokens: int = 700,
        retries: int = 2,
    ) -> str:
        if not self.client:
            raise LLMUnavailable(self.last_error or "No LLM API key is configured.")
        last_exc: Optional[Exception] = None
        for attempt in range(retries + 1):
            try:
                response = self.client.chat.completions.create(
                    model=self.model,
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                    temperature=temperature,
                    max_tokens=max_tokens,
                )
                return (response.choices[0].message.content or "").strip()
            except Exception as exc:  # pragma: no cover - network/provider
                last_exc = exc
                logger.warning(f"LLM text call failed (attempt {attempt + 1}): {exc}")
        raise LLMUnavailable(str(last_exc) if last_exc else "LLM call failed")


@lru_cache(maxsize=1)
def get_llm_client() -> LLMClient:
    return LLMClient()
