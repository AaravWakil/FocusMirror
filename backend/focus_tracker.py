import time
from datetime import datetime


class FocusTracker:
    """Accumulate face-present and face-absent time for one live session."""

    def __init__(self, away_threshold: float = 5.0):
        self.away_threshold = float(away_threshold)
        self.session_start = None
        self.last_update = None
        self.ended_at = None
        self.focus_time = 0.0
        self.away_time = 0.0
        self.away_started = None
        self.is_away = False
        self.face_detected = False
        self.interruptions = 0
        self.paused = False
        self._absence_counted = False

    def start_session(self):
        if self.session_start is None:
            self.session_start = time.time()
            self.last_update = self.session_start

    def _settle_interval(self, now: float):
        if self.last_update is None or self.paused or self.ended_at is not None:
            return
        elapsed = max(0.0, now - self.last_update)
        if self.is_away and self.away_started is not None:
            # The grace period is still treated as focused time. Only the part
            # of this interval after the threshold is counted as away time.
            threshold_at = self.away_started + self.away_threshold
            away_from = max(self.last_update, threshold_at)
            away_elapsed = max(0.0, now - away_from)
            focus_elapsed = max(0.0, elapsed - away_elapsed)
            self.focus_time += focus_elapsed
            self.away_time += away_elapsed
            if now >= threshold_at and not self._absence_counted:
                self.interruptions += 1
                self._absence_counted = True
        elif self.face_detected:
            self.focus_time += elapsed
        self.last_update = now

    def update(self, face_detected: bool):
        if self.ended_at is not None or self.paused:
            return
        if self.session_start is None:
            self.start_session()
        now = time.time()
        self._settle_interval(now)
        present = bool(face_detected)
        if present:
            self.is_away = False
            self.face_detected = True
            self.away_started = None
            self._absence_counted = False
        else:
            self.face_detected = False
            if not self.is_away:
                self.is_away = True
                self.away_started = now
                self._absence_counted = False

    def pause(self):
        if self.ended_at is not None or self.paused:
            return
        now = time.time()
        self._settle_interval(now)
        self.paused = True
        self.last_update = now
        self.away_started = None
        self.is_away = False
        self.face_detected = False

    def resume(self):
        if self.ended_at is not None or not self.paused:
            return
        self.paused = False
        self.last_update = time.time()

    def get_stats(self):
        now = time.time()
        focus = self.focus_time
        away = self.away_time
        if not self.paused and self.ended_at is None and self.last_update is not None:
            elapsed = max(0.0, now - self.last_update)
            if self.is_away and self.away_started is not None:
                threshold_at = self.away_started + self.away_threshold
                away_from = max(self.last_update, threshold_at)
                away_elapsed = max(0.0, now - away_from)
                focus += max(0.0, elapsed - away_elapsed)
                away += away_elapsed
            elif self.face_detected:
                focus += elapsed
        total = focus + away
        return {
            "focus_time": round(focus, 2),
            "away_time": round(away, 2),
            "interruptions": self.interruptions,
            "focus_percentage": round(focus / total * 100, 2) if total else 0,
            "total_time": round(total, 2),
            "is_away": self.is_away,
            "face_detected": self.face_detected,
            "paused": self.paused,
        }

    def end_session(self):
        if self.session_start is None:
            self.ended_at = self.ended_at or time.time()
            return self.get_stats()
        if self.ended_at is None:
            now = time.time()
            self._settle_interval(now)
            self.ended_at = now
        return self.get_stats()

    def get_start_datetime(self):
        return datetime.fromtimestamp(self.session_start).isoformat(timespec="seconds") if self.session_start else None

    def get_end_datetime(self):
        return datetime.fromtimestamp(self.ended_at).isoformat(timespec="seconds") if self.ended_at else None
