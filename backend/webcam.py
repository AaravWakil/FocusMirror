"""Persist user-requested webcam snapshots uploaded by the browser."""
from datetime import datetime
from io import BytesIO
from pathlib import Path

from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
SNAPSHOT_DIR = BASE_DIR / "data" / "snapshots"
SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)

def save_snapshot(image_bytes: bytes) -> Path:
    """Validate and save one explicitly uploaded JPEG-compatible image."""
    with Image.open(BytesIO(image_bytes)) as source:
        image = source.convert("RGB")
    filename = datetime.now().strftime("snapshot_%Y%m%d_%H%M%S_%f.jpg")
    path = SNAPSHOT_DIR / filename
    image.save(path, format="JPEG", quality=90, optimize=True)
    return path
