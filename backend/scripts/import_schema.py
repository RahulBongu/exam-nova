"""
Import database/schema.sql into the MySQL database configured in
backend/.env (DB_HOST / DB_PORT / DB_USER / DB_PASSWORD).

Intended for setting up a fresh HOSTED database (Railway MySQL public
endpoint, TiDB Cloud, Aiven, ...) before first deployment:

    cd backend
    .venv\\Scripts\\activate
    python scripts/import_schema.py

The schema creates the `examnova` database (if missing) and all tables.
It is safe to re-run: tables are created with IF NOT EXISTS and no
existing data is deleted.
"""

import os
import sys
from pathlib import Path

import pymysql
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")

SCHEMA_PATH = PROJECT_ROOT / "database" / "schema.sql"

if not SCHEMA_PATH.exists():
    print(f"Schema file not found: {SCHEMA_PATH}")
    sys.exit(1)

db_user = os.getenv("DB_USER")
db_password = os.getenv("DB_PASSWORD")

if not db_user or db_password is None:
    print("DB_USER or DB_PASSWORD is missing from backend/.env")
    sys.exit(1)

connect_kwargs = {
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "3306")),
    "user": db_user,
    "password": db_password,
    "autocommit": True,
    "client_flag": pymysql.constants.CLIENT.MULTI_STATEMENTS,
}

if os.getenv("DB_SSL", "").strip().lower() in ("1", "true", "yes"):
    connect_kwargs["ssl"] = {}

print(f"Connecting to {connect_kwargs['host']}:{connect_kwargs['port']} ...")
print(f"Importing {SCHEMA_PATH} ...")

try:
    connection = pymysql.connect(**connect_kwargs)
except Exception as error:
    print("Could not connect to the database:")
    print("Error:", error)
    sys.exit(1)

try:
    sql_text = SCHEMA_PATH.read_text(encoding="utf-8")

    with connection.cursor() as cursor:
        cursor.execute(sql_text)

        # The schema ends with USE examnova in the same session, but
        # select it explicitly before listing tables.
        cursor.execute("USE examnova")
        cursor.execute("SHOW TABLES")
        tables = [row[0] for row in cursor.fetchall()]

    print("\nSchema imported successfully. Tables:")
    for table in tables:
        print(f"  - {table}")
except Exception as error:
    print("Schema import failed:")
    print("Error:", error)
    sys.exit(1)
finally:
    connection.close()
