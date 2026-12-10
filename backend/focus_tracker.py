
import time
from datetime import datetime


class FocusTracker:

    def __init__(self, away_threshold=5):

        self.away_threshold = away_threshold

        self.session_start = None
        self.last_update = None
        self.ended_at = None

        self.focus_time = 0.0
        self.away_time = 0.0

        self.away_started = None
        self.is_away = False

        self.interruptions = 0
        self.paused = False

    def start_session(self):

        if self.session_start is not None:
            return

        self.session_start = time.time()
        self.last_update = self.session_start

        print("Focus session started!")

    def pause(self):
        if self.ended_at is not None or self.paused:
            return
        current_time = time.time()
        if self.is_away and self.away_started is not None:
            absence_duration = current_time - self.away_started
            if absence_duration >= self.away_threshold:
                self.away_time += absence_duration
            else:
                self.focus_time += absence_duration
        elif self.last_update is not None:
            self.focus_time += max(0.0, current_time - self.last_update)
        self.paused = True
        self.last_update = current_time
        self.away_started = None
        self.is_away = False

    def resume(self):
        if self.ended_at is not None or not self.paused:
            return
        self.paused = False
        self.last_update = time.time()

    def update(self, face_detected):

        if self.ended_at is not None or self.paused:
            return

        if self.session_start is None:
            self.start_session()

        current_time = time.time()

        elapsed = current_time - self.last_update
        self.last_update = current_time

        if face_detected:

            if self.is_away:

                if self.away_started is not None:
                    absence_duration = (
                        current_time - self.away_started
                    )

                    if absence_duration >= self.away_threshold:
                        self.away_time += absence_duration

                self.away_started = None
                self.is_away = False

            else:
                self.focus_time += elapsed

        else:

            if not self.is_away:
                self.away_started = current_time
                self.is_away = True

                # A short absence is provisionally counted as focus.
                self.focus_time += elapsed

            elif (
                self.away_started is not None
                and current_time - self.away_started >= self.away_threshold
            ):

                self.is_away = True

                # Count one interruption when the absence crosses threshold.
                if current_time - self.away_started - elapsed < self.away_threshold:
                    self.interruptions += 1

    def get_stats(self):

        current_time = time.time()

        focus = self.focus_time
        away = self.away_time

        if (
            self.is_away
            and self.away_started is not None
        ):

            absence_duration = current_time - self.away_started

            if absence_duration >= self.away_threshold:
                away += absence_duration
            else:
                focus += absence_duration

        total_time = focus + away

        focus_percentage = (
            (focus / total_time) * 100
            if total_time > 0
            else 0
        )

        return {
            "focus_time": round(focus, 2),
            "away_time": round(away, 2),
            "interruptions": self.interruptions,
            "focus_percentage": round(focus_percentage, 2),
            "total_time": round(total_time, 2),
            "is_away": self.is_away,
            "face_detected": self.face_detected
        }

    def end_session(self):

        if self.session_start is None:
            return self.get_stats()

        if self.ended_at is None:

            current_time = time.time()

            if self.is_away and self.away_started is not None:

                absence_duration = (
                    current_time - self.away_started
                )

                if absence_duration >= self.away_threshold:
                    self.away_time += absence_duration
                else:
                    self.focus_time += absence_duration

                self.away_started = None

            self.ended_at = current_time

        return self.get_stats()

    def get_start_datetime(self):

        if self.session_start is None:
            return None

        return datetime.fromtimestamp(
            self.session_start
        ).isoformat(timespec="seconds")

    def get_end_datetime(self):

        if self.ended_at is None:
            return None

        return datetime.fromtimestamp(
            self.ended_at
        ).isoformat(timespec="seconds")
