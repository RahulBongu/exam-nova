
from getpass import getpass

from sqlalchemy import text
from pwdlib import PasswordHash

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import engine

password_hash = PasswordHash.recommended()


def create_admin():
    print("\n===== ExamNova Administrator Setup =====")

    username = input("Enter administrator username: ").strip()

    if not username:
        print("Username cannot be empty.")
        return

    password = getpass("Enter administrator password: ")
    confirm_password = getpass("Confirm administrator password: ")

    if len(password) < 12:
        print("Password must contain at least 12 characters.")
        return

    if password != confirm_password:
        print("Passwords do not match.")
        return

    hashed_password = password_hash.hash(password)

    try:
        with engine.begin() as connection:

            existing_user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE username = :username
                """),
                {"username": username},
            ).first()

            if existing_user:
                print("This username already exists.")
                return

            connection.execute(
                text("""
                    INSERT INTO users
                    (username, password_hash, role, student_id)
                    VALUES
                    (:username, :password_hash, 'ADMIN', NULL)
                """),
                {
                    "username": username,
                    "password_hash": hashed_password,
                },
            )

        print("\nAdministrator account created successfully!")

    except Exception as error:
        print("\nCould not create administrator account.")
        print("Error:", error)


if __name__ == "__main__":
    create_admin()
