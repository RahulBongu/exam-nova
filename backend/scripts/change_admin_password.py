
from getpass import getpass

from sqlalchemy import text
from pwdlib import PasswordHash

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import engine

password_hash = PasswordHash.recommended()


def change_admin_password():
    print("\n===== ExamNova Admin Password Change =====")

    username = input("Enter administrator username: ").strip()

    if not username:
        print("Username cannot be empty.")
        return

    new_password = getpass("Enter new password: ")
    confirm_password = getpass("Confirm new password: ")

    if len(new_password) < 12:
        print("Password must contain at least 12 characters.")
        return

    if new_password != confirm_password:
        print("Passwords do not match.")
        return

    hashed_password = password_hash.hash(new_password)

    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE username = :username
                      AND role = 'ADMIN'
                """),
                {"username": username},
            ).first()

            if not result:
                print("Administrator account not found.")
                return

            connection.execute(
                text("""
                    UPDATE users
                    SET password_hash = :password_hash
                    WHERE user_id = :user_id
                """),
                {
                    "password_hash": hashed_password,
                    "user_id": result.user_id,
                },
            )

        print("\nAdministrator password changed successfully!")

    except Exception as error:
        print("\nPassword change failed.")
        print("Error:", error)


if __name__ == "__main__":
    change_admin_password()
