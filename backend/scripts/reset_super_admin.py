
from pwdlib import PasswordHash
from sqlalchemy import text

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import engine
import getpass

password_hash = PasswordHash.recommended()

new_password = getpass.getpass("Enter new SUPER_ADMIN password: ")
confirm_password = getpass.getpass("Confirm new password: ")

if new_password != confirm_password:
    print("Passwords do not match.")
    raise SystemExit(1)

if len(new_password) < 12:
    print("Use a password with at least 12 characters.")
    raise SystemExit(1)

hashed_password = password_hash.hash(new_password)

with engine.begin() as connection:
    result = connection.execute(
        text("""
            UPDATE users
            SET password_hash = :password_hash
            WHERE user_id = 1
              AND username = 'admin'
              AND role = 'SUPER_ADMIN'
        """),
        {"password_hash": hashed_password}
    )

    if result.rowcount != 1:
        raise RuntimeError(
            "SUPER_ADMIN account was not updated."
        )

print("SUPER_ADMIN password updated successfully.")
