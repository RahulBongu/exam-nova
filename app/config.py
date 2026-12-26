from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
INSTANCE_DIR = BASE_DIR / "instance"


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class BaseConfig:
    ENV_NAME = os.environ.get("EXAMGUARD_ENV", "development").strip().lower()
    _BASE_PATH = BASE_DIR
    BASE_DIR = str(_BASE_PATH)
    INSTANCE_PATH = str(INSTANCE_DIR)
    SECRET_KEY = os.environ.get("SECRET_KEY", "")

    # SQLite stored outside static assets in instance/
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        f"sqlite:///{(INSTANCE_DIR / 'examguard.db').as_posix()}",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
    }

    # Security / Cookies / CSRF
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = _parse_bool(os.environ.get("SESSION_COOKIE_SECURE"), False)
    REMEMBER_COOKIE_HTTPONLY = True
    REMEMBER_COOKIE_SAMESITE = "Lax"
    REMEMBER_COOKIE_SECURE = SESSION_COOKIE_SECURE
    WTF_CSRF_ENABLED = True
    WTF_CSRF_TIME_LIMIT = int(os.environ.get("WTF_CSRF_TIME_LIMIT", "3600"))
    WTF_CSRF_HEADERS = ["X-CSRFToken", "X-CSRF-Token"]
    MAX_CONTENT_LENGTH = int(os.environ.get("MAX_CONTENT_LENGTH_MB", "16")) * 1024 * 1024

    # Private storage (never under app/static/)
    EVIDENCE_DIR = os.environ.get("EVIDENCE_DIR", str(INSTANCE_DIR / "evidence"))
    UPLOAD_TMP_DIR = os.environ.get("UPLOAD_TMP_DIR", str(INSTANCE_DIR / "uploads"))
    MODELS_PRIVATE_DIR = os.environ.get("MODELS_PRIVATE_DIR", str(_BASE_PATH / "models"))
    CERTS_DIR = os.environ.get("CERTS_DIR", str(INSTANCE_DIR / "certs"))
    VIDEO_FIXTURES_DIR = os.environ.get("VIDEO_FIXTURES_DIR", str(INSTANCE_DIR / "video_fixtures"))

    # Monitoring / retention defaults
    EVIDENCE_RETENTION_DAYS = int(os.environ.get("EVIDENCE_RETENTION_DAYS", "30"))
    LIVE_SNAPSHOT_INTERVAL_SECONDS = int(os.environ.get("LIVE_SNAPSHOT_INTERVAL_SECONDS", "5"))
    LIVE_SNAPSHOT_TTL_SECONDS = int(os.environ.get("LIVE_SNAPSHOT_TTL_SECONDS", "30"))
    LIVE_SNAPSHOT_MAX_BYTES = int(os.environ.get("LIVE_SNAPSHOT_MAX_BYTES", str(350 * 1024)))
    EVIDENCE_MAX_BYTES = int(os.environ.get("EVIDENCE_MAX_BYTES", str(2 * 1024 * 1024)))

    # Rate limiting for failed login attempts
    LOGIN_MAX_ATTEMPTS = int(os.environ.get("LOGIN_MAX_ATTEMPTS", "5"))
    LOGIN_WINDOW_SECONDS = int(os.environ.get("LOGIN_WINDOW_SECONDS", "300"))
    LOGIN_LOCKOUT_SECONDS = int(os.environ.get("LOGIN_LOCKOUT_SECONDS", "300"))

    # Hall worker settings (CPU-first)
    HALL_DEFAULT_FPS = float(os.environ.get("HALL_DEFAULT_FPS", "2.0"))
    HALL_MAX_CONCURRENT_STREAMS = int(os.environ.get("HALL_MAX_CONCURRENT_STREAMS", "2"))
    HALL_BUFFER_SECONDS = int(os.environ.get("HALL_BUFFER_SECONDS", "10"))

    # Feature / seed guardrails
    ALLOW_DEMO_SEED = _parse_bool(os.environ.get("ALLOW_DEMO_SEED"), False)
    SOCKETIO_CORS_ALLOWED_ORIGINS = None  # Same-origin only by default


class DevelopmentConfig(BaseConfig):
    ENV_NAME = "development"
    DEBUG = False
    ALLOW_DEMO_SEED = _parse_bool(os.environ.get("ALLOW_DEMO_SEED"), True)
    # Ephemeral random key if unset locally; persisted in .env for cross-restart sessions
    SECRET_KEY = os.environ.get("SECRET_KEY") or secrets.token_hex(32)


class TestingConfig(BaseConfig):
    ENV_NAME = "testing"
    TESTING = True
    DEBUG = False
    WTF_CSRF_ENABLED = True
    ALLOW_DEMO_SEED = True
    SECRET_KEY = "testing-only-not-for-production-" + "x" * 32
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    LOGIN_MAX_ATTEMPTS = 5
    LOGIN_WINDOW_SECONDS = 300
    LOGIN_LOCKOUT_SECONDS = 300


class ProductionConfig(BaseConfig):
    ENV_NAME = "production"
    DEBUG = False
    ALLOW_DEMO_SEED = False
    SESSION_COOKIE_SECURE = _parse_bool(os.environ.get("SESSION_COOKIE_SECURE"), True)
    REMEMBER_COOKIE_SECURE = SESSION_COOKIE_SECURE


CONFIG_MAP = {
    "development": DevelopmentConfig,
    "testing": TestingConfig,
    "production": ProductionConfig,
}


def resolve_config(env_name: str | None = None):
    name = (env_name or os.environ.get("EXAMGUARD_ENV") or "development").strip().lower()
    cls = CONFIG_MAP.get(name, DevelopmentConfig)
    if name == "production":
        key = os.environ.get("SECRET_KEY", "")
        if not key or key.startswith("replace-with-") or len(key) < 32:
            raise RuntimeError(
                "Production startup blocked: set a strong SECRET_KEY (>=32 chars) in environment/.env."
            )
    return cls
