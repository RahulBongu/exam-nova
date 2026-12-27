
import os
from datetime import timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import URL

# College wall-clock timezone. MySQL sessions are pinned to UTC so NOW() is
# unambiguous even when the database server uses a different system timezone;
# exam schedules (stored as local college date + time) are shifted by this
# offset when compared against NOW().
COLLEGE_TIMEZONE = timezone(timedelta(hours=5, minutes=30))
COLLEGE_OFFSET_MINUTES = 330

# Load .env from the same folder as database.py
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(env_path)

# Optional single connection string. When DATABASE_URL is set (the norm
# on Railway/Render and other hosts), it takes precedence over the
# discrete DB_* variables below.
database_url = os.getenv("DATABASE_URL")

connect_args = {}
if os.getenv("DB_SSL", "").strip().lower() in ("1", "true", "yes"):
    # Required by hosted MySQL providers such as TiDB Cloud.
    connect_args["ssl"] = {}

if database_url:
    normalized_url = database_url.strip()
    if normalized_url.startswith("mysql://"):
        normalized_url = "mysql+pymysql://" + normalized_url[len("mysql://"):]

    engine = create_engine(
        normalized_url,
        pool_pre_ping=True,
        connect_args=connect_args,
    )
else:
    # Read database settings
    db_user = os.getenv("DB_USER")
    db_password = os.getenv("DB_PASSWORD")

    if not db_user or db_password is None:
        raise RuntimeError(
            "DB_USER or DB_PASSWORD is missing from backend/.env"
        )

    connection_url = URL.create(
        drivername="mysql+pymysql",
        username=db_user,
        password=db_password,
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "3306")),
        database=os.getenv("DB_NAME", "examnova"),
    )

    engine = create_engine(
        connection_url,
        pool_pre_ping=True,
        connect_args=connect_args,
    )

@event.listens_for(engine, "connect")
def set_session_timezone_utc(dbapi_connection, connection_record):
    """Pin every MySQL session to UTC so NOW() never depends on host TZ."""
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("SET time_zone = '+00:00'")
    finally:
        cursor.close()


def test_db_connection():
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT DATABASE()")
        ).scalar()
