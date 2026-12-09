from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "FraudWatch — Financial Transaction Integrity Testing Lab"
    HMAC_SECRET_KEY: str = "fraudwatch-local-sandbox-hmac-secret-change-me"
    SANDBOX_ADMIN_KEY: str = "fraudwatch-lab-admin-key"
    NONCE_TTL_SECONDS: int = 60
    TIMESTAMP_SKEW_SECONDS: int = 60
    DATABASE_URL: str = f"sqlite:///{(BACKEND_DIR / 'fraudwatch.db').as_posix()}"

    HF_TOKEN: str = ""
    HF_MODEL_ID: str = "Qwen/Qwen2.5-7B-Instruct"
    HF_PROVIDER: str = "auto"
    HF_ENABLED: bool = True
    HF_TIMEOUT_SECONDS: int = 20

    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
