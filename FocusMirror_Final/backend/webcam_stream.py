
import cv2
import threading
import av

from streamlit_webrtc import VideoProcessorBase
from focus_tracker import FocusTracker
from database import save_monitoring_session


class FocusVideoProcessor(VideoProcessorBase):

    def __init__(self):

        self.lock = threading.Lock()

        self.tracker = FocusTracker(away_threshold=5)
        self.tracker.start_session()

        self.session_saved = False
        self.saved_session_id = None

        self.face_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades +
            "haarcascade_frontalface_default.xml"
        )

    def recv(self, frame):

        image = frame.to_ndarray(format="bgr24")

        gray = cv2.cvtColor(
            image,
            cv2.COLOR_BGR2GRAY
        )

        faces = self.face_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(60, 60)
        )

        face_detected = len(faces) > 0

        with self.lock:

            self.tracker.update(face_detected)
            stats = self.tracker.get_stats()

        if face_detected:
            status = "PRESENT"
            color = (0, 255, 0)
        else:
            status = "AWAY"
            color = (0, 0, 255)

        for (x, y, w, h) in faces:

            cv2.rectangle(
                image,
                (x, y),
                (x + w, y + h),
                color,
                2
            )

        cv2.putText(
            image,
            f"Status: {status}",
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            color,
            2
        )

        cv2.putText(
            image,
            f"Focus: {stats['focus_time']} sec",
            (20, 80),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 255),
            2
        )

        return av.VideoFrame.from_ndarray(
            image,
            format="bgr24"
        )

    def get_stats(self):

        with self.lock:
            return self.tracker.get_stats()

    def finish_session(self):

        with self.lock:

            if self.session_saved:
                return self.saved_session_id

            stats = self.tracker.end_session()

            started_at = self.tracker.get_start_datetime()
            ended_at = self.tracker.get_end_datetime()

            if started_at is None or ended_at is None:
                return None

            self.saved_session_id = save_monitoring_session(
                started_at=started_at,
                ended_at=ended_at,
                focus_seconds=stats["focus_time"],
                away_seconds=stats["away_time"],
                interruptions=stats["interruptions"],
                focus_percentage=stats["focus_percentage"]
            )

            self.session_saved = True

            return self.saved_session_id
