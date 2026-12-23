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
    # one-click sign-in to the seeded test student/instructor on the login page (testing only)
    demo_login: bool = False
    # KMUTNB SSO (OAuth 2.0). Off until client id, secret and redirect URI are all set.
    # The redirect URI must match the one registered at sso.kmutnb.ac.th exactly, e.g.
    # http://localhost:3000/api/v1/auth/sso/callback (the web app forwards /api/v1 here).
    sso_base_url: str = "https://sso.kmutnb.ac.th"
    sso_client_id: str = ""
    sso_client_secret: str = ""
    sso_redirect_uri: str = ""
    sso_scope: str = "openid profile email student_info"
    # PKCE (S256) is listed in the SSO discovery document; turn off if the server refuses it
    sso_pkce: bool = True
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
