from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent
DEFAULT_DATABASE_PATH = (
    "/tmp/sentinel.db" if os.environ.get("VERCEL") else str(BACKEND_DIR / "data" / "sentinel.db")
)

# Google Gemini exposes an OpenAI-compatible endpoint, so the existing
# LangChain ChatOpenAI integration can talk to Gemini without extra packages.
GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"


class Settings(BaseSettings):
    app_name: str = "Sentinel AI Command"
    app_version: str = "1.0.0"
    database_path: str = DEFAULT_DATABASE_PATH
    mongodb_uri: str | None = None
    mongodb_db: str = "sentinel_ai"
    mongodb_collection: str = "state_snapshot"
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Optional LLM integration. When no key is supplied the platform runs a fully
    # deterministic local reasoning engine, so every feature remains functional.
    #
    # Supported configurations:
    #   1. Google Gemini via GEMINI_API_KEY (+ optional LLM_MODEL, default gemini-3.5-flash-lite).
    #      Requests go through Gemini's OpenAI-compatible endpoint.
    #   2. Any OpenAI-compatible provider via OPENAI_API_KEY, optional
    #      OPENAI_BASE_URL and LLM_MODEL (default gpt-4o-mini).
    # If both keys are present, OPENAI_API_KEY takes precedence.
    llm_enabled: bool = True
    openai_api_key: str | None = None
    openai_base_url: str | None = None
    gemini_api_key: str | None = None
    gemini_base_url: str = GEMINI_OPENAI_BASE_URL
    llm_model: str | None = None
    llm_temperature: float = 0.15

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_DIR / ".env"), str(ROOT_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ------------------------------------------------------------- LLM helpers
    @property
    def llm_using_gemini(self) -> bool:
        has_openai = bool(self.openai_api_key and self.openai_api_key.strip())
        has_gemini = bool(self.gemini_api_key and self.gemini_api_key.strip())
        return has_gemini and not has_openai

    @property
    def llm_api_key(self) -> str | None:
        if self.openai_api_key and self.openai_api_key.strip():
            return self.openai_api_key.strip()
        if self.gemini_api_key and self.gemini_api_key.strip():
            return self.gemini_api_key.strip()
        return None

    @property
    def llm_configured(self) -> bool:
        # LLM_ENABLED=false forces the deterministic local engine even when a key exists.
        return bool(self.llm_enabled) and self.llm_api_key is not None

    @property
    def llm_base_url(self) -> str | None:
        if self.openai_base_url and self.openai_base_url.strip():
            return self.openai_base_url.strip()
        if self.llm_using_gemini:
            return (self.gemini_base_url or GEMINI_OPENAI_BASE_URL).strip()
        return None

    @property
    def llm_model_name(self) -> str:
        if self.llm_model and self.llm_model.strip():
            return self.llm_model.strip()
        return DEFAULT_GEMINI_MODEL if self.llm_using_gemini else DEFAULT_OPENAI_MODEL

    @property
    def llm_provider(self) -> str:
        if not self.llm_configured:
            return "Sentinel local reasoning engine"
        base = (self.llm_base_url or "").lower()
        if "generativelanguage.googleapis.com" in base:
            return "Google Gemini (OpenAI-compatible)"
        if "openai.com" in base or not base:
            return "OpenAI"
        return "OpenAI-compatible"

    @property
    def mongodb_configured(self) -> bool:
        return bool(self.mongodb_uri and self.mongodb_uri.strip())

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
