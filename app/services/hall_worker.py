"""Modular camera/video source adapter and bounded CPU-first hall worker.

Supports:
  - webcam index (e.g. "0")
  - RTSP URL (e.g. "rtsp://...")
  - local video file inside instance/video_fixtures/ (never arbitrary traversal)

Honest status: a configured URL is NEVER treated as connected until OpenCV actually
reads a frame. Missing cameras or bad frames transition cleanly to disconnected/error.
"""

from __future__ import annotations

import os
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from app.services.hall_rules import DetectionBox, HallEventCandidate, HallRuleState, SeatZone, evaluate_hall_frame


class HallObjectDetector:
    """Replaceable detector interface. Default returns honest 'unavailable' status."""

    name: str = "unavailable"
    available: bool = False

    def detect(self, frame_bgr: np.ndarray) -> list[DetectionBox]:
        return []


class UnavailableHallDetector(HallObjectDetector):
    name = "no_local_hall_detector_installed"
    available = False


@dataclass
class WorkerStats:
    camera_id: int
    status: str = "stopped"  # stopped, connecting, active, error, unavailable
    is_simulated: bool = False
    frames_processed: int = 0
    bad_frames: int = 0
    events_emitted: int = 0
    avg_infer_ms: float = 0.0
    last_error: str | None = None
    last_frame_ts: float | None = None
    detector_name: str = "unavailable"
    buffered_frames: int = 0


def resolve_capture_source(source_type: str, source_uri: str, fixtures_dir: str) -> tuple[int | str | None, str | None]:
    stype = (source_type or "").strip().lower()
    uri = (source_uri or "").strip()
    if stype == "webcam":
        try:
            idx = int(uri)
            if idx < 0 or idx > 16:
                return None, "Webcam index out of valid range (0-16)."
            return idx, None
        except ValueError:
            return None, "Webcam source must be a numeric index (e.g. 0)."
    if stype == "rtsp":
        if not uri.lower().startswith(("rtsp://", "rtsps://")):
            return None, "RTSP URL must start with rtsp:// or rtsps://."
        return uri, None
    if stype == "video_file":
        root = Path(fixtures_dir).resolve()
        safe = os.path.basename(uri)
        if not safe or safe != uri:
            return None, "Video fixture must be a plain filename inside instance/video_fixtures/."
        path = (root / safe).resolve()
        if root not in path.parents or not path.is_file():
            return None, f"Video fixture not found: {safe}"
        return str(path), None
    return None, f"Unsupported camera source type: {stype}"


def encode_annotated_jpeg(frame_bgr: np.ndarray, zones: list[SeatZone], label_text: str) -> bytes | None:
    try:
        out = frame_bgr.copy()
        h, w = out.shape[:2]
        for z in zones:
            if len(z.polygon) >= 3:
                pts = np.array([[int(px * w), int(py * h)] for px, py in z.polygon], dtype=np.int32)
                cv2.polylines(out, [pts], isClosed=True, color=(216, 78, 29), thickness=2)
                x0, y0 = int(pts[0][0]), max(16, int(pts[0][1]) - 4)
                cv2.putText(out, z.seat_label, (x0, y0), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (216, 78, 29), 1)
        cv2.putText(out, label_text[:80], (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (15, 23, 42), 3)
        cv2.putText(out, label_text[:80], (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
        ok, buf = cv2.imencode(".jpg", out, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
        return buf.tobytes() if ok else None
    except Exception:
        return None


def encode_clip_avi(frames_bgr: list[np.ndarray], fps: float = 2.0) -> bytes | None:
    """Encodes a bounded in-memory frame ring buffer into a temporary AVI event clip."""
    if not frames_bgr:
        return None
    import tempfile

    h, w = frames_bgr[0].shape[:2]
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".avi")
        os.close(fd)
        fourcc = cv2.VideoWriter_fourcc(*"MJPG")
        writer = cv2.VideoWriter(tmp_path, fourcc, max(1.0, fps), (w, h))
        if not writer.isOpened():
            return None
        for fr in frames_bgr:
            resized = fr if fr.shape[:2] == (h, w) else cv2.resize(fr, (w, h))
            writer.write(resized)
        writer.release()
        return Path(tmp_path).read_bytes()
    except Exception:
        return None
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


class HallStreamWorker:
    """Bounded single-stream background worker (CPU-first ~2 fps)."""

    def __init__(
        self,
        *,
        camera_id: int,
        source_type: str,
        source_uri: str,
        fixtures_dir: str,
        zones: list[SeatZone],
        fps_target: float = 2.0,
        buffer_seconds: int = 10,
        is_simulated: bool = False,
        detector: HallObjectDetector | None = None,
        on_event: Callable[[HallEventCandidate, bytes | None, bytes | None], None] | None = None,
    ) -> None:
        self.camera_id = camera_id
        self.source_type = source_type
        self.source_uri = source_uri
        self.fixtures_dir = fixtures_dir
        self.zones = zones
        self.fps_target = max(0.2, min(5.0, float(fps_target)))
        self.buffer_max = max(2, int(self.fps_target * max(1, buffer_seconds)))
        self.is_simulated = is_simulated
        self.detector = detector or UnavailableHallDetector()
        self.on_event = on_event

        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._buffer: deque[np.ndarray] = deque(maxlen=self.buffer_max)
        self._latest_jpeg: bytes | None = None
        self.stats = WorkerStats(
            camera_id=camera_id,
            status="stopped",
            is_simulated=is_simulated,
            detector_name=self.detector.name,
        )

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, name=f"hall-cam-{self.camera_id}", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 3.0) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=timeout)
        with self._lock:
            self.stats.status = "stopped"
            self._buffer.clear()
            self.stats.buffered_frames = 0

    def latest_jpeg(self) -> bytes | None:
        with self._lock:
            return self._latest_jpeg

    def get_stats(self) -> dict:
        with self._lock:
            return {
                "camera_id": self.stats.camera_id,
                "status": self.stats.status,
                "is_simulated": self.stats.is_simulated,
                "frames_processed": self.stats.frames_processed,
                "bad_frames": self.stats.bad_frames,
                "events_emitted": self.stats.events_emitted,
                "avg_infer_ms": round(self.stats.avg_infer_ms, 2),
                "last_error": self.stats.last_error,
                "detector_name": self.stats.detector_name,
                "buffered_frames": self.stats.buffered_frames,
            }

    def _run(self) -> None:
        target, err = resolve_capture_source(self.source_type, self.source_uri, self.fixtures_dir)
        if err or target is None:
            with self._lock:
                self.stats.status = "unavailable"
                self.stats.last_error = err or "Invalid source"
            return

        with self._lock:
            self.stats.status = "connecting"
        cap = cv2.VideoCapture(target)
        if not cap.isOpened():
            with self._lock:
                self.stats.status = "error"
                self.stats.last_error = "Could not open camera/video source."
            return

        rule_state = HallRuleState()
        interval = 1.0 / self.fps_target
        total_ms = 0.0
        try:
            while not self._stop_event.is_set():
                t0 = time.monotonic()
                ok, frame = cap.read()
                if not ok or frame is None or frame.size == 0:
                    with self._lock:
                        self.stats.bad_frames += 1
                    if self.source_type == "video_file":
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        if self.stats.bad_frames > 10:
                            with self._lock:
                                self.stats.status = "error"
                                self.stats.last_error = "Video fixture produced repeated unreadable frames."
                            break
                    time.sleep(0.25)
                    continue

                # Downscale to bounded width for CPU-friendly processing
                h, w = frame.shape[:2]
                if w > 640:
                    scale = 640.0 / w
                    frame = cv2.resize(frame, (640, int(h * scale)))

                t_inf0 = time.monotonic()
                dets = self.detector.detect(frame) if self.detector.available else []
                infer_ms = (time.monotonic() - t_inf0) * 1000.0
                total_ms += infer_ms

                candidates, rule_state = evaluate_hall_frame(
                    timestamp=time.time(),
                    zones=self.zones,
                    detections=dets,
                    state=rule_state,
                )

                label = f"{'SIMULATED ' if self.is_simulated else ''}CAM {self.camera_id} | Det: {self.detector.name}"
                jpg = encode_annotated_jpeg(frame, self.zones, label)

                with self._lock:
                    self._buffer.append(frame)
                    self.stats.status = "active"
                    self.stats.frames_processed += 1
                    self.stats.avg_infer_ms = total_ms / self.stats.frames_processed
                    self.stats.last_frame_ts = time.time()
                    self.stats.buffered_frames = len(self._buffer)
                    self.stats.last_error = None
                    if jpg:
                        self._latest_jpeg = jpg

                if candidates and self.on_event:
                    clip_bytes = encode_clip_avi(list(self._buffer), fps=self.fps_target)
                    for cand in candidates:
                        self.on_event(cand, jpg, clip_bytes)
                        with self._lock:
                            self.stats.events_emitted += 1

                elapsed = time.monotonic() - t0
                sleep_for = max(0.05, interval - elapsed)
                self._stop_event.wait(sleep_for)
        finally:
            cap.release()


class HallWorkerManager:
    """Bounds concurrent hall workers according to HALL_MAX_CONCURRENT_STREAMS."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._workers: dict[int, HallStreamWorker] = {}

    def active_count(self) -> int:
        with self._lock:
            return sum(1 for w in self._workers.values() if w.get_stats()["status"] in ("connecting", "active"))

    def start_worker(self, worker: HallStreamWorker, max_concurrent: int = 2) -> tuple[bool, str]:
        with self._lock:
            existing = self._workers.get(worker.camera_id)
            if existing and existing.get_stats()["status"] in ("connecting", "active"):
                return True, "Worker already running."
            active = sum(
                1 for w in self._workers.values() if w.get_stats()["status"] in ("connecting", "active")
            )
            if active >= max_concurrent:
                return False, f"Concurrent stream limit reached ({max_concurrent}). Stop another stream first."
            self._workers[worker.camera_id] = worker
        worker.start()
        return True, "Worker started."

    def stop_worker(self, camera_id: int) -> bool:
        with self._lock:
            w = self._workers.pop(camera_id, None)
        if w:
            w.stop()
            return True
        return False

    def get_status(self, camera_id: int) -> dict | None:
        with self._lock:
            w = self._workers.get(camera_id)
        return w.get_stats() if w else None

    def get_snapshot(self, camera_id: int) -> bytes | None:
        with self._lock:
            w = self._workers.get(camera_id)
        return w.latest_jpeg() if w else None

    def all_statuses(self) -> dict[int, dict]:
        with self._lock:
            items = list(self._workers.items())
        return {cid: w.get_stats() for cid, w in items}

    def shutdown_all(self) -> None:
        with self._lock:
            workers = list(self._workers.values())
            self._workers.clear()
        for w in workers:
            w.stop(timeout=2.0)


hall_worker_manager = HallWorkerManager()
