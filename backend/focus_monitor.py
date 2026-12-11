
import cv2
import time

from focus_tracker import FocusTracker


def run_focus_monitor():

    camera = cv2.VideoCapture(0)

    if not camera.isOpened():
        print("Webcam unavailable")
        return

    face_cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades +
        "haarcascade_frontalface_default.xml"
    )

    tracker = FocusTracker(away_threshold=5)

    tracker.start_session()

    print("Focus Mirror monitoring started")
    print("Press Q to stop")

    while True:

        success, frame = camera.read()

        if not success:
            break

        gray = cv2.cvtColor(
            frame,
            cv2.COLOR_BGR2GRAY
        )

        faces = face_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(60, 60)
        )

        face_detected = len(faces) > 0

        tracker.update(face_detected)

        stats = tracker.get_stats()

        if face_detected:
            status = "PRESENT"
            color = (0, 255, 0)
        else:
            status = "AWAY"
            color = (0, 0, 255)

        for (x, y, w, h) in faces:

            cv2.rectangle(
                frame,
                (x, y),
                (x + w, y + h),
                color,
                2
            )

        cv2.putText(
            frame,
            f"Status: {status}",
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            color,
            2
        )

        cv2.putText(
            frame,
            f"Focus: {stats['focus_time']:.1f}s",
            (20, 80),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            f"Away: {stats['away_time']:.1f}s",
            (20, 115),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            f"Focus: {stats['focus_percentage']:.1f}%",
            (20, 150),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            f"Interruptions: {stats['interruptions']}",
            (20, 185),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 255),
            2
        )

        cv2.imshow(
            "FOCUS MIRROR - LIVE MONITOR",
            frame
        )

        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

    camera.release()
    cv2.destroyAllWindows()

    print("\nFINAL SESSION REPORT")
    print(tracker.get_stats())


if __name__ == "__main__":
    run_focus_monitor()
