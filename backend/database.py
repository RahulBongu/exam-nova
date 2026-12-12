import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

# Load .env from the same folder as database.py
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(env_path)

database_url_override = os.getenv("DATABASE_URL")

if database_url_override:
    engine = create_engine(database_url_override, pool_pre_ping=True)
else:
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

    engine = create_engine(connection_url, pool_pre_ping=True)


def test_db_connection():
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT DATABASE()")
        ).scalar()
