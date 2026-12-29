"""Admin-only Face ID enrollment and matching using normalized facial landmark vectors.

Stores only compact 48-float numeric descriptors (never raw face photographs).
"""

import json
import math
from datetime import timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine

router = APIRouter(prefix="/face-id", tags=["Face ID"])

DESCRIPTOR_LENGTH = 48
DEFAULT_MATCH_THRESHOLD = 0.992
MAX_EUCLIDEAN_DISTANCE = 0.13


class FaceEnrollRequest(BaseModel):
    descriptor: list[float] = Field(min_length=DESCRIPTOR_LENGTH, max_length=DESCRIPTOR_LENGTH)
    sample_count: int = Field(default=1, ge=1, le=50)


class FaceVerifyRequest(BaseModel):
    descriptor: list[float] = Field(min_length=DESCRIPTOR_LENGTH, max_length=DESCRIPTOR_LENGTH)
    threshold: float = Field(default=DEFAULT_MATCH_THRESHOLD, ge=0.5, le=0.999)


def iso_utc(value):
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_face_profiles_table(connection):
    connection.execute(
        text("""
            CREATE TABLE IF NOT EXISTS student_face_profiles (
                face_id INT AUTO_INCREMENT PRIMARY KEY,
                student_id INT NOT NULL UNIQUE,
                descriptor_json TEXT NOT NULL,
                sample_count INT NOT NULL DEFAULT 1,
                enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_face_student (student_id)
            )
        """)
    )


def normalize_descriptor(values: list[float]) -> list[float]:
    if len(values) != DESCRIPTOR_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Face descriptor must contain exactly {DESCRIPTOR_LENGTH} numbers.",
        )
    if any(not math.isfinite(float(v)) for v in values):
        raise HTTPException(status_code=400, detail="Face descriptor contains invalid values.")
    norm = math.sqrt(sum(float(v) * float(v) for v in values))
    if norm < 1e-6:
        raise HTTPException(status_code=400, detail="Face descriptor cannot be empty.")
    return [round(float(v) / norm, 6) for v in values]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def euclidean_distance(a: list[float], b: list[float]) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


@router.get("/")
def list_face_profiles():
    try:
        with engine.begin() as connection:
            ensure_face_profiles_table(connection)
            rows = connection.execute(
                text("""
                    SELECT
                        fp.face_id,
                        fp.student_id,
                        s.register_number,
                        s.full_name,
                        fp.sample_count,
                        fp.enrolled_at,
                        fp.updated_at
                    FROM student_face_profiles fp
                    JOIN students s ON s.student_id = fp.student_id
                    ORDER BY s.register_number
                """)
            ).mappings().all()

        profiles = [
            {
                "face_id": row["face_id"],
                "student_id": row["student_id"],
                "register_number": row["register_number"],
                "full_name": row["full_name"],
                "sample_count": int(row["sample_count"] or 1),
                "enrolled_at": iso_utc(row["enrolled_at"]),
                "updated_at": iso_utc(row["updated_at"]),
            }
            for row in rows
        ]
        return {"count": len(profiles), "profiles": profiles}
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Could not retrieve Face ID profiles.")


@router.post("/enroll/{student_id}")
def enroll_student_face(student_id: int, request: FaceEnrollRequest):
    normalized = normalize_descriptor(request.descriptor)
    payload_json = json.dumps(normalized)

    try:
        with engine.begin() as connection:
            ensure_face_profiles_table(connection)
            student = connection.execute(
                text("SELECT student_id, register_number, full_name FROM students WHERE student_id = :sid"),
                {"sid": student_id},
            ).mappings().first()
            if not student:
                raise HTTPException(status_code=404, detail="Student not found.")

            connection.execute(
                text("""
                    INSERT INTO student_face_profiles (student_id, descriptor_json, sample_count)
                    VALUES (:sid, :desc_json, :samples)
                    ON DUPLICATE KEY UPDATE
                        descriptor_json = VALUES(descriptor_json),
                        sample_count = VALUES(sample_count)
                """),
                {"sid": student_id, "desc_json": payload_json, "samples": request.sample_count},
            )

            saved = connection.execute(
                text("""
                    SELECT face_id, student_id, sample_count, enrolled_at, updated_at
                    FROM student_face_profiles
                    WHERE student_id = :sid
                """),
                {"sid": student_id},
            ).mappings().first()

        return {
            "message": "Face ID enrolled successfully.",
            "profile": {
                "face_id": saved["face_id"],
                "student_id": student["student_id"],
                "register_number": student["register_number"],
                "full_name": student["full_name"],
                "sample_count": int(saved["sample_count"] or 1),
                "enrolled_at": iso_utc(saved["enrolled_at"]),
                "updated_at": iso_utc(saved["updated_at"]),
            },
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Could not save Face ID profile.")


@router.delete("/{student_id}")
def delete_student_face(student_id: int):
    try:
        with engine.begin() as connection:
            ensure_face_profiles_table(connection)
            result = connection.execute(
                text("DELETE FROM student_face_profiles WHERE student_id = :sid"),
                {"sid": student_id},
            )
            if result.rowcount == 0:
                raise HTTPException(status_code=404, detail="Face ID profile not found.")
        return {"message": "Face ID removed.", "student_id": student_id}
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Could not delete Face ID profile.")


@router.post("/verify")
def verify_face_descriptor(request: FaceVerifyRequest):
    probe = normalize_descriptor(request.descriptor)

    try:
        with engine.begin() as connection:
            ensure_face_profiles_table(connection)
            rows = connection.execute(
                text("""
                    SELECT
                        fp.student_id,
                        s.register_number,
                        s.full_name,
                        fp.descriptor_json
                    FROM student_face_profiles fp
                    JOIN students s ON s.student_id = fp.student_id
                """)
            ).mappings().all()

        if not rows:
            return {
                "matched": False,
                "message": "No student Face ID profiles are enrolled yet.",
                "best_score": None,
                "student": None,
                "candidates": [],
            }

        scored = []
        for row in rows:
            try:
                stored = json.loads(row["descriptor_json"])
            except Exception:
                continue
            if not isinstance(stored, list) or len(stored) != DESCRIPTOR_LENGTH:
                continue
            cos = cosine_similarity(probe, stored)
            dist = euclidean_distance(probe, stored)
            scored.append({
                "student_id": row["student_id"],
                "register_number": row["register_number"],
                "full_name": row["full_name"],
                "score": round(cos, 4),
                "distance": round(dist, 4),
            })

        scored.sort(key=lambda item: item["score"], reverse=True)
        top = scored[0] if scored else None
        matched = bool(
            top
            and top["score"] >= request.threshold
            and top["distance"] <= MAX_EUCLIDEAN_DISTANCE
        )

        return {
            "matched": matched,
            "threshold": request.threshold,
            "best_score": top["score"] if top else None,
            "message": (
                f"Matched {top['full_name']} ({round(top['score'] * 100, 1)}% similarity)."
                if matched and top
                else "No confident Face ID match found."
            ),
            "student": top if matched else None,
            "candidates": scored[:3],
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Could not verify Face ID profile.")
