from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings, read from environment variables (see .env.example)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://ced:ced@localhost:5432/ced"
    upload_dir: Path = Path("data/uploads")
    max_upload_bytes: int = 20 * 1024 * 1024
    # practice recordings: up to ~70 min of audio
    max_audio_bytes: int = 300 * 1024 * 1024
    # "dev" also trusts the X-Dev-User header (tests, Swagger). Login itself uses
    # the ced_session cookie. Set AUTH_MODE=local on a server.
    auth_mode: str = "dev"
    session_hours: int = 12
    cookie_secure: bool = False
    cors_origins: list[str] = ["http://localhost:3000"]
    # background jobs (Celery) and speech recognition
    redis_url: str = "redis://localhost:6379/0"
    asr_engine: str = "openthai-edge"
    asr_threads: int = 4
    # longest clip accepted, in minutes (teaching clips run 30-50 minutes)
    max_video_minutes: int = 70
    # keep the downloaded audio after transcription (off: saves disk)
    keep_audio: bool = False
    # LLM (Ollama) that compares the transcript with the lesson plan
    ollama_url: str = "http://localhost:11434"
    llm_label_model: str = "scb10x/typhoon2.5-qwen3-4b"
    llm_review_model: str = "scb10x/typhoon2.5-qwen3-4b"
    llm_timeout_s: int = 1800


settings = Settings()
