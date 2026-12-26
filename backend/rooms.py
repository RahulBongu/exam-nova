
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine

router = APIRouter(prefix="/rooms", tags=["Rooms"])


class RoomCreate(BaseModel):
    room_name: str = Field(min_length=1, max_length=100)
    capacity: int = Field(gt=0, le=10000)


class RoomUpdate(BaseModel):
    room_name: str = Field(min_length=1, max_length=100)
    capacity: int = Field(gt=0, le=10000)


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

            rooms = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "count": len(rooms),
                "rooms": rooms
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve rooms from the database"
        )


@router.post("/")
def create_room(room: RoomCreate):
    room_name = room.room_name.strip()

    if not room_name:
        raise HTTPException(
            status_code=400,
            detail="Room name cannot be empty"
        )

    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    INSERT INTO rooms (room_name, capacity)
                    VALUES (:room_name, :capacity)
                """),
                {"room_name": room_name, "capacity": room.capacity}
            )

            room_id = result.lastrowid

            new_room = connection.execute(
                text("""
                    SELECT room_id, room_name, capacity
                    FROM rooms
                    WHERE room_id = :room_id
                """),
                {"room_id": room_id}
            ).mappings().first()

            return {
                "message": "Room created successfully",
                "room": dict(new_room)
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create the room. Please check the database."
        )


@router.put("/{room_id}")
def update_room(room_id: int, room: RoomUpdate):
    room_name = room.room_name.strip()

    if not room_name:
        raise HTTPException(
            status_code=400,
            detail="Room name cannot be empty"
        )

    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    UPDATE rooms
                    SET room_name = :room_name,
                        capacity = :capacity
                    WHERE room_id = :room_id
                """),
                {
                    "room_name": room_name,
                    "capacity": room.capacity,
                    "room_id": room_id
                }
            )

            if result.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail="Room not found"
                )

            updated_room = connection.execute(
                text("""
                    SELECT room_id, room_name, capacity
                    FROM rooms
                    WHERE room_id = :room_id
                """),
                {"room_id": room_id}
            ).mappings().first()

            return {
                "message": "Room updated successfully",
                "room": dict(updated_room)
            }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update the room. Please check the database."
        )


@router.delete("/{room_id}")
def delete_room(room_id: int):
    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("DELETE FROM rooms WHERE room_id = :room_id"),
                {"room_id": room_id}
            )

            if result.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail="Room not found"
                )

            return {
                "message": "Room deleted successfully",
                "room_id": room_id
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail=(
                "This room cannot be deleted because it is referenced by "
                "seats or seating assignments."
            )
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete the room. Please check the database."
        )
