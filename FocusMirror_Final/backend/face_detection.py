
import cv2
import time

def run_face_detection():

    camera = cv2.VideoCapture(0)

    if not camera.isOpened():
        print("ERROR: Webcam not detected")
        return

    face_cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades +
        "haarcascade_frontalface_default.xml"
    )

    print("Focus Mirror: Face detection started")
    print("Press Q to quit")

    while True:

        success, frame = camera.read()

        if not success:
            print("Camera frame error")
            break

        gray = cv2.cvtColor(
            frame, cv2.COLOR_BGR2GRAY
        )

        faces = face_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(60, 60)
        )

        if len(faces) > 0:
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
            "Status: " + status,
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            1,
            color,
            2
        )

        cv2.imshow("Focus Mirror - Live Detection", frame)

        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

    camera.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    run_face_detection()
