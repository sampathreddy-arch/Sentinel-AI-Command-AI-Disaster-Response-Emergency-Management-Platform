"""Optional LangChain LLM integration with graceful offline degradation.

Supported providers (configured through environment / ``.env``):

* Google Gemini via ``GEMINI_API_KEY`` — routed through Gemini's
  OpenAI-compatible chat-completions endpoint with the model selected by
  ``LLM_MODEL`` (default ``gemini-3.5-flash-lite`` for low-latency live use).
* Any OpenAI-compatible provider via ``OPENAI_API_KEY`` and optional
  ``OPENAI_BASE_URL`` / ``LLM_MODEL``.

Prompts are executed through a LangChain LCEL chain
(``ChatPromptTemplate | ChatOpenAI | StrOutputParser``). Without a key — or if
the provider call fails — the caller receives ``text=None`` and falls back to
the deterministic local reasoning engine, so the platform never breaks.
"""
from __future__ import annotations

import time
from typing import Any

from ..config import Settings, get_settings


class LLMService:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self._chain: Any = None
        self._init_error: str | None = None

    @property
    def configured(self) -> bool:
        return self.settings.llm_configured

    def status(self) -> dict[str, Any]:
        configured = self.configured
        return {
            "configured": configured,
            "mode": "llm" if configured else "local-reasoning",
            "provider": self.settings.llm_provider,
            "model": self.settings.llm_model_name if configured else "deterministic-rules-v1",
            "framework": "LangChain LCEL + LangGraph",
            "note": (
                f"{self.settings.llm_provider} narrative generation enabled via LangChain LCEL; "
                "every prompt is grounded in live operational state with local fallback."
                if configured
                else "No LLM key configured. Agent workflow and copilot use grounded, deterministic reasoning over live state."
            ),
            "error": self._init_error,
        }

    def _get_chain(self) -> Any:
        if self._chain is not None:
            return self._chain
        from langchain_core.output_parsers import StrOutputParser
        from langchain_core.prompts import ChatPromptTemplate
        from langchain_openai import ChatOpenAI

        kwargs: dict[str, Any] = {
            "model": self.settings.llm_model_name,
            "temperature": self.settings.llm_temperature,
            "api_key": self.settings.llm_api_key,
            # One attempt per request keeps the UI responsive: on timeout or
            # provider error the caller immediately degrades to local reasoning.
            "timeout": 40,
            "max_retries": 0,
            # Always use /chat/completions so Google's OpenAI-compatible endpoint works.
            "use_responses_api": False,
        }
        base_url = self.settings.llm_base_url
        if base_url:
            kwargs["base_url"] = base_url
        llm = ChatOpenAI(**kwargs)
        prompt = ChatPromptTemplate.from_messages([
            ("system", "{system_prompt}"),
            ("human", "{user_prompt}"),
        ])
        self._chain = prompt | llm | StrOutputParser()
        return self._chain

    def invoke(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        started = time.perf_counter()
        if not self.configured:
            return {"text": None, "mode": "local-reasoning", "model": None, "latency_ms": 0,
                    "error": None}
        try:
            chain = self._get_chain()
            text = chain.invoke({"system_prompt": system_prompt, "user_prompt": user_prompt})
            self._init_error = None
            return {
                "text": str(text).strip() or None,
                "mode": "llm",
                "model": self.settings.llm_model_name,
                "latency_ms": int((time.perf_counter() - started) * 1000),
                "error": None,
            }
        except Exception as exc:  # pragma: no cover - depends on external provider
            self._init_error = f"{type(exc).__name__}: {exc}"[:600]
            return {
                "text": None,
                "mode": "local-reasoning-fallback",
                "model": self.settings.llm_model_name,
                "latency_ms": int((time.perf_counter() - started) * 1000),
                "error": self._init_error,
            }


_llm_singleton: LLMService | None = None


def get_llm() -> LLMService:
    global _llm_singleton
    if _llm_singleton is None:
        _llm_singleton = LLMService()
    return _llm_singleton
