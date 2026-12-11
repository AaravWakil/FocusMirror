
import cv2
import os
from datetime import datetime

def save_snapshot():
    """Capture and save a webcam snapshot."""

    camera = cv2.VideoCapture(0)

    if not camera.isOpened():
        raise RuntimeError("Could not access webcam")

    success, frame = camera.read()
    camera.release()

    if not success:
        raise RuntimeError("Failed to capture webcam image")

    os.makedirs("snapshots", exist_ok=True)

    filename = datetime.now().strftime(
        "snapshot_%Y%m%d_%H%M%S.jpg"
    )

    filepath = os.path.join("snapshots", filename)

    cv2.imwrite(filepath, frame)

    return filepath

from pathlib import Path
from datetime import datetime
from PIL import Image
from io import BytesIO

BASE_DIR = Path(__file__).resolve().parent
SNAPSHOT_DIR = BASE_DIR / "snapshots"

SNAPSHOT_DIR.mkdir(exist_ok=True)


def save_snapshot(image_bytes):

    image = Image.open(BytesIO(image_bytes)).convert("RGB")

    filename = (
        datetime.now().strftime("snapshot_%Y%m%d_%H%M%S")
        + ".jpg"
    )

    path = SNAPSHOT_DIR / filename

    image.save(path, quality=90)

    return path