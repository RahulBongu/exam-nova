
from fastapi import APIRouter, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine

router = APIRouter(
    prefix="/seating",
    tags=["Seating Assignments"]
)


# View existing seating assignments
@router.get("/")
def get_seating_assignments(exam_id: int | None = None):
    query = """
        SELECT
            sa.assignment_id,
            sa.exam_id,
            e.exam_name,
            s.student_id,
            s.register_number,
            s.full_name,
            r.room_id,
            r.room_name,
            st.seat_id,
            st.seat_number,
            sa.assigned_at
        FROM seating_assignments sa
        JOIN exams e ON sa.exam_id = e.exam_id
        JOIN students s ON sa.student_id = s.student_id
        JOIN rooms r ON sa.room_id = r.room_id
        JOIN seats st
            ON sa.seat_id = st.seat_id
            AND sa.room_id = st.room_id
    """

    params = {}

    if exam_id is not None:
        query += " WHERE sa.exam_id = :exam_id"
        params["exam_id"] = exam_id

    query += " ORDER BY r.room_name, st.seat_number"

    try:
        with engine.connect() as connection:
            result = connection.execute(text(query), params)

            assignments = [
                dict(row._mapping) for row in result
            ]

            return {
                "count": len(assignments),
                "assignments": assignments
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve seating assignments"
        )


# Generate seating assignments for an offline exam
@router.post("/generate/{exam_id}")
def generate_seating(exam_id: int):
    try:
        with engine.begin() as connection:

            # 1. Check that the exam exists and is offline
            exam = connection.execute(
                text("""
                    SELECT exam_id, mode
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            if exam is None:
                raise HTTPException(
                    status_code=404,
                    detail="Exam not found"
                )

            if exam["mode"] != "OFFLINE":
                raise HTTPException(
                    status_code=400,
                    detail="Seating allocation is only for offline exams"
                )

            # 2. Count students already assigned in each room
            room_counts = connection.execute(
                text("""
                    SELECT
                        sa.room_id,
                        COUNT(*) AS assigned_count,
                        r.capacity
                    FROM seating_assignments sa
                    JOIN rooms r ON r.room_id = sa.room_id
                    WHERE sa.exam_id = :exam_id
                    GROUP BY sa.room_id, r.capacity
                """),
                {"exam_id": exam_id}
            ).mappings().all()

            used_by_room = {
                row["room_id"]: row["assigned_count"]
                for row in room_counts
            }

            for row in room_counts:
                if row["assigned_count"] > row["capacity"]:
                    raise HTTPException(
                        status_code=409,
                        detail="Existing assignments exceed room capacity"
                    )

            # 3. Find registered students without a seat
            students = connection.execute(
                text("""
                    SELECT
                        er.student_id,
                        s.register_number,
                        s.full_name
                    FROM exam_registrations er
                    JOIN students s
                        ON s.student_id = er.student_id
                    LEFT JOIN seating_assignments sa
                        ON sa.exam_id = er.exam_id
                        AND sa.student_id = er.student_id
                    WHERE er.exam_id = :exam_id
                      AND sa.assignment_id IS NULL
                    ORDER BY s.register_number
                """),
                {"exam_id": exam_id}
            ).mappings().all()

            # 4. Find seats not already occupied in this exam
            seats = connection.execute(
                text("""
                    SELECT
                        st.seat_id,
                        st.seat_number,
                        r.room_id,
                        r.room_name,
                        r.capacity
                    FROM seats st
                    JOIN rooms r ON r.room_id = st.room_id
                    WHERE NOT EXISTS (
                        SELECT 1
                        FROM seating_assignments sa
                        WHERE sa.exam_id = :exam_id
                          AND sa.seat_id = st.seat_id
                    )
                    ORDER BY r.room_id, st.seat_number
                """),
                {"exam_id": exam_id}
            ).mappings().all()

            # 5. Respect each room's configured capacity
            new_counts = {}
            free_seats = []

            for seat in seats:
                room_id = seat["room_id"]

                already_used = used_by_room.get(room_id, 0)
                selected = new_counts.get(room_id, 0)

                if already_used + selected < seat["capacity"]:
                    free_seats.append(seat)
                    new_counts[room_id] = selected + 1

            # 6. Check capacity before inserting anything
            if len(free_seats) < len(students):
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Not enough available seats. "
                        f"{len(students)} students need seats, "
                        f"but only {len(free_seats)} are available."
                    )
                )

            # 7. Assign each unassigned student to one free seat
            created = []

            for student, seat in zip(students, free_seats):
                connection.execute(
                    text("""
                        INSERT INTO seating_assignments
                            (exam_id, student_id, room_id, seat_id)
                        VALUES
                            (:exam_id, :student_id, :room_id, :seat_id)
                    """),
                    {
                        "exam_id": exam_id,
                        "student_id": student["student_id"],
                        "room_id": seat["room_id"],
                        "seat_id": seat["seat_id"]
                    }
                )

                created.append({
                    "register_number": student["register_number"],
                    "full_name": student["full_name"],
                    "room_name": seat["room_name"],
                    "seat_number": seat["seat_number"]
                })

            return {
                "exam_id": exam_id,
                "new_assignments": len(created),
                "assignments": created,
                "message": (
                    "Seating allocation completed"
                    if created
                    else "All registered students are already assigned"
                )
            }

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail=(
                "An assignment conflict occurred. "
                "Refresh the seating list and try again."
            )
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database error while generating seating"
        )
