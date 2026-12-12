from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine

router = APIRouter(prefix="/rooms", tags=["Rooms"])


class RoomCreate(BaseModel):
    room_name: str = Field(min_length=1, max_length=100)
    capacity: int = Field(ge=1, le=500)


class RoomUpdate(BaseModel):
    room_name: str = Field(min_length=1, max_length=100)
    capacity: int = Field(ge=1, le=500)


def format_seat_label(index: int) -> str:
    return f"S{index:02d}"


@router.get("/")
def get_rooms():
    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        r.room_id,
                        r.room_name,
                        r.capacity,
                        COUNT(s.seat_id) AS available_seats
                    FROM rooms r
                    LEFT JOIN seats s
                        ON r.room_id = s.room_id
                    GROUP BY
                        r.room_id,
                        r.room_name,
                        r.capacity
                    ORDER BY r.room_id
                """)
            )

            rooms = [dict(row._mapping) for row in result]
            return {
                "count": len(rooms),
                "rooms": rooms,
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve rooms from the database",
        )


@router.post("/")
def create_room(room: RoomCreate):
    room_name = room.room_name.strip()
    if not room_name:
        raise HTTPException(status_code=400, detail="Room name is required")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("""
                    SELECT room_id
                    FROM rooms
                    WHERE LOWER(room_name) = LOWER(:room_name)
                    LIMIT 1
                """),
                {"room_name": room_name},
            ).first()

            if existing:
                raise HTTPException(
                    status_code=409,
                    detail="A room with this name already exists",
                )

            result = connection.execute(
                text("""
                    INSERT INTO rooms (room_name, capacity)
                    VALUES (:room_name, :capacity)
                """),
                {"room_name": room_name, "capacity": room.capacity},
            )
            room_id = result.lastrowid

            for index in range(1, room.capacity + 1):
                connection.execute(
                    text("""
                        INSERT INTO seats (room_id, seat_number)
                        VALUES (:room_id, :seat_number)
                    """),
                    {"room_id": room_id, "seat_number": format_seat_label(index)},
                )

            created = connection.execute(
                text("""
                    SELECT
                        r.room_id,
                        r.room_name,
                        r.capacity,
                        COUNT(s.seat_id) AS available_seats
                    FROM rooms r
                    LEFT JOIN seats s ON s.room_id = r.room_id
                    WHERE r.room_id = :room_id
                    GROUP BY r.room_id, r.room_name, r.capacity
                """),
                {"room_id": room_id},
            ).mappings().first()

        return {
            "message": f"Room '{room_name}' created with {room.capacity} seats",
            "room": dict(created),
        }
    except HTTPException:
        raise
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="A room with this name already exists",
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create room",
        )


@router.put("/{room_id}")
def update_room(room_id: int, room: RoomUpdate):
    if room_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid room ID")

    room_name = room.room_name.strip()
    if not room_name:
        raise HTTPException(status_code=400, detail="Room name is required")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("SELECT room_id, capacity FROM rooms WHERE room_id = :room_id"),
                {"room_id": room_id},
            ).mappings().first()

            if not existing:
                raise HTTPException(status_code=404, detail="Room not found")

            duplicate = connection.execute(
                text("""
                    SELECT room_id
                    FROM rooms
                    WHERE LOWER(room_name) = LOWER(:room_name)
                      AND room_id != :room_id
                    LIMIT 1
                """),
                {"room_name": room_name, "room_id": room_id},
            ).first()

            if duplicate:
                raise HTTPException(
                    status_code=409,
                    detail="Another room already uses this name",
                )

            assigned_count = connection.execute(
                text("""
                    SELECT COUNT(*)
                    FROM seating_assignments
                    WHERE room_id = :room_id
                """),
                {"room_id": room_id},
            ).scalar() or 0

            if room.capacity < assigned_count:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Capacity cannot be less than currently assigned seats ({assigned_count})"
                    ),
                )

            connection.execute(
                text("""
                    UPDATE rooms
                    SET room_name = :room_name, capacity = :capacity
                    WHERE room_id = :room_id
                """),
                {"room_name": room_name, "capacity": room.capacity, "room_id": room_id},
            )

            existing_seats = connection.execute(
                text("""
                    SELECT seat_id, seat_number
                    FROM seats
                    WHERE room_id = :room_id
                    ORDER BY seat_id
                """),
                {"room_id": room_id},
            ).mappings().all()

            current_seat_count = len(existing_seats)

            if room.capacity > current_seat_count:
                existing_labels = {s["seat_number"] for s in existing_seats}
                counter = 1
                added = 0
                needed = room.capacity - current_seat_count
                while added < needed:
                    label = format_seat_label(counter)
                    counter += 1
                    if label in existing_labels:
                        continue
                    connection.execute(
                        text("""
                            INSERT INTO seats (room_id, seat_number)
                            VALUES (:room_id, :seat_number)
                        """),
                        {"room_id": room_id, "seat_number": label},
                    )
                    existing_labels.add(label)
                    added += 1
            elif room.capacity < current_seat_count:
                to_remove = current_seat_count - room.capacity
                unassigned_seats = connection.execute(
                    text("""
                        SELECT s.seat_id
                        FROM seats s
                        WHERE s.room_id = :room_id
                          AND NOT EXISTS (
                              SELECT 1
                              FROM seating_assignments sa
                              WHERE sa.seat_id = s.seat_id
                          )
                        ORDER BY s.seat_id DESC
                    """),
                    {"room_id": room_id},
                ).mappings().all()

                for seat in unassigned_seats[:to_remove]:
                    connection.execute(
                        text("DELETE FROM seats WHERE seat_id = :seat_id"),
                        {"seat_id": seat["seat_id"]},
                    )

            updated = connection.execute(
                text("""
                    SELECT
                        r.room_id,
                        r.room_name,
                        r.capacity,
                        COUNT(s.seat_id) AS available_seats
                    FROM rooms r
                    LEFT JOIN seats s ON s.room_id = r.room_id
                    WHERE r.room_id = :room_id
                    GROUP BY r.room_id, r.room_name, r.capacity
                """),
                {"room_id": room_id},
            ).mappings().first()

        return {
            "message": "Room updated successfully",
            "room": dict(updated),
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update room",
        )


@router.delete("/{room_id}")
def delete_room(room_id: int):
    if room_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid room ID")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("SELECT room_id FROM rooms WHERE room_id = :room_id"),
                {"room_id": room_id},
            ).first()

            if not existing:
                raise HTTPException(status_code=404, detail="Room not found")

            has_assignments = connection.execute(
                text("""
                    SELECT assignment_id
                    FROM seating_assignments
                    WHERE room_id = :room_id
                    LIMIT 1
                """),
                {"room_id": room_id},
            ).first()

            if has_assignments:
                raise HTTPException(
                    status_code=409,
                    detail="Cannot delete room while seating assignments reference it",
                )

            connection.execute(
                text("DELETE FROM seats WHERE room_id = :room_id"),
                {"room_id": room_id},
            )
            connection.execute(
                text("DELETE FROM rooms WHERE room_id = :room_id"),
                {"room_id": room_id},
            )

        return {
            "message": "Room deleted successfully",
            "room_id": room_id,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete room",
        )
