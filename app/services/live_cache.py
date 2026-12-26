"""Bounded thread-safe in-memory cache for transient live monitoring snapshots.

Routine low-resolution frames are held ONLY in memory with a short TTL and are
never written to disk.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from dataclasses import dataclass


@dataclass
class CachedSnapshot:
    jpeg_bytes: bytes
    captured_at: float
    captured_iso: str
    content_type: str = "image/jpeg"


class LiveSnapshotCache:
    def __init__(self, max_entries: int = 200, ttl_seconds: int = 30) -> None:
        self._lock = threading.Lock()
        self._max_entries = max_entries
        self._ttl_seconds = ttl_seconds
        self._data: OrderedDict[tuple[int, int], CachedSnapshot] = OrderedDict()

    def put(
        self,
        exam_id: int,
        student_user_id: int,
        jpeg_bytes: bytes,
        captured_iso: str,
        *,
        ttl_seconds: int | None = None,
    ) -> None:
        key = (exam_id, student_user_id)
        now = time.monotonic()
        with self._lock:
            self._prune_unlocked(now, ttl_seconds or self._ttl_seconds)
            self._data[key] = CachedSnapshot(
                jpeg_bytes=jpeg_bytes, captured_at=now, captured_iso=captured_iso
            )
            self._data.move_to_end(key)
            while len(self._data) > self._max_entries:
                self._data.popitem(last=False)

    def get(
        self, exam_id: int, student_user_id: int, *, ttl_seconds: int | None = None
    ) -> CachedSnapshot | None:
        key = (exam_id, student_user_id)
        now = time.monotonic()
        ttl = ttl_seconds or self._ttl_seconds
        with self._lock:
            snap = self._data.get(key)
            if snap is None:
                return None
            if (now - snap.captured_at) > ttl:
                del self._data[key]
                return None
            return snap

    def _prune_unlocked(self, now: float, ttl: int) -> None:
        expired = [k for k, v in self._data.items() if (now - v.captured_at) > ttl]
        for k in expired:
            del self._data[k]

    def clear_exam(self, exam_id: int) -> None:
        with self._lock:
            keys = [k for k in self._data if k[0] == exam_id]
            for k in keys:
                del self._data[k]

    def stats(self) -> dict:
        now = time.monotonic()
        with self._lock:
            self._prune_unlocked(now, self._ttl_seconds)
            return {"entries": len(self._data), "ttl_seconds": self._ttl_seconds}


live_snapshot_cache = LiveSnapshotCache()
