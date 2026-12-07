from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings, read from environment variables (see .env.example)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://ced:ced@localhost:5432/ced"
    upload_dir: Path = Path("data/uploads")
    max_upload_bytes: int = 20 * 1024 * 1024
    # "dev" trusts the X-Dev-User header so the API can be tested before
    # real login (local accounts, then KMUTNB SSO) is built. Never use it on a server.
    auth_mode: str = "dev"
    cors_origins: list[str] = ["http://localhost:3000"]


settings = Settings()
