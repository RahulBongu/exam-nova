
from getpass import getpass

from pwdlib import PasswordHash
from sqlalchemy import text

from database import engine

password_hash = PasswordHash.recommended()

username = "student1"
student_id = 1

password = getpass("Enter a password for student1: ")
confirm_password = getpass("Confirm the password: ")

if not password:
    print("Password cannot be empty.")
    raise SystemExit

if password != confirm_password:
    print("Passwords do not match.")
    raise SystemExit

hashed_password = password_hash.hash(password)

with engine.begin() as connection:
    student = connection.execute(
        text("""
            SELECT student_id
            FROM students
            WHERE student_id = :student_id
        """),
        {"student_id": student_id}
    ).first()

    if not student:
        print("Student record not found.")
        raise SystemExit

    existing = connection.execute(
        text("""
            SELECT user_id
            FROM users
            WHERE username = :username
               OR student_id = :student_id
        """),
        {
            "username": username,
            "student_id": student_id
        }
    ).first()

    if existing:
        print("A user account already exists for this username or student.")
        raise SystemExit

    connection.execute(
        text("""
            INSERT INTO users
                (username, password_hash, role, student_id)
            VALUES
                (:username, :password_hash, 'STUDENT', :student_id)
        """),
        {
            "username": username,
            "password_hash": hashed_password,
            "student_id": student_id
        }
    )

print("Student login account created successfully!")
print("Username: student1")
print("Role: STUDENT")
print("Student ID: 1")
