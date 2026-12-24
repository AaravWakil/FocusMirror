import sqlite3
from contextlib import contextmanager
from pathlib import Path

from auth import current_user

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "focus_mirror.db"

DATA_DIR.mkdir(exist_ok=True)


_ready = set()


def db_path():
    uid = current_user.get()  # each signed-in user gets a private database
    return DATA_DIR / f"user_{uid}.db" if uid else DB_PATH


@contextmanager
def get_connection():
    path = db_path()
    if path not in _ready:
        _ready.add(path)
        initialise_database()
    conn = sqlite3.connect(path, timeout=30)
    try:
        conn.execute("PRAGMA busy_timeout=30000")
        conn.execute("PRAGMA journal_mode=WAL")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_monitoring_session(row_id, ended_at, focus, away, interruptions, percentage):
    with get_connection() as conn:
        conn.execute("UPDATE sessions SET ended_at=?,duration_minutes=?,focus_seconds=?,away_seconds=?,interruptions=?,focus_percentage=? WHERE id=?",
                     (ended_at, (focus + away) / 60, focus, away, interruptions, percentage, row_id))


def initialise_database():

    with get_connection() as conn:

        conn.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                subject TEXT,
                task TEXT,
                focus_rating INTEGER,
                completed INTEGER DEFAULT 0,
                notes TEXT,
                duration_minutes REAL
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS sensor_readings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                recorded_at TEXT NOT NULL,
                lux REAL,
                motion INTEGER,
                source TEXT
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS activity_usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                usage_date TEXT NOT NULL,
                session_key TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL,
                name TEXT NOT NULL,
                seconds REAL NOT NULL DEFAULT 0,
                UNIQUE(usage_date, session_key, source, name)
            )
        """)

        # Upgrade databases created by earlier Focus Mirror versions.
        existing = {row[1] for row in conn.execute("PRAGMA table_info(sessions)").fetchall()}
        migrations = {
            "focus_seconds": "REAL DEFAULT 0",
            "away_seconds": "REAL DEFAULT 0",
            "interruptions": "INTEGER DEFAULT 0",
            "focus_percentage": "REAL DEFAULT 0",
        }
        for column, definition in migrations.items():
            if column not in existing:
                conn.execute(f"ALTER TABLE sessions ADD COLUMN {column} {definition}")


def save_session(
    started_at,
    ended_at,
    subject,
    task,
    focus_rating,
    completed,
    notes,
    duration_minutes
):

    with get_connection() as conn:

        cursor = conn.execute("""
            INSERT INTO sessions (
                started_at,
                ended_at,
                subject,
                task,
                focus_rating,
                completed,
                notes,
                duration_minutes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            started_at,
            ended_at,
            subject,
            task,
            focus_rating,
            int(completed),
            notes,
            duration_minutes
        ))

        return cursor.lastrowid


def save_sensor_reading(lux, motion, source="simulator"):

    from datetime import datetime

    timestamp = datetime.now().isoformat(
        timespec="seconds"
    )

    with get_connection() as conn:

        conn.execute("""
            INSERT INTO sensor_readings (
                recorded_at, lux, motion, source
            )
            VALUES (?, ?, ?, ?)
        """, (
            timestamp,
            lux,
            None if motion is None else int(motion),
            source
        ))


def get_sessions():

    with get_connection() as conn:

        return conn.execute("""
            SELECT * FROM sessions
            ORDER BY started_at DESC
        """).fetchall()


def get_sensor_readings(limit=500):

    with get_connection() as conn:

        return conn.execute("""
            SELECT * FROM sensor_readings
            ORDER BY recorded_at DESC
            LIMIT ?
        """, (limit,)).fetchall()


def get_session_count():

    with get_connection() as conn:

        result = conn.execute(
            "SELECT COUNT(*) FROM sessions"
        ).fetchone()

    return result[0]


def delete_all_data():

    with get_connection() as conn:

        conn.execute("DELETE FROM sessions")
        conn.execute("DELETE FROM sensor_readings")

def save_monitoring_session(
    started_at,
    ended_at,
    focus_seconds,
    away_seconds,
    interruptions,
    focus_percentage,
    subject="General Study",
    task="Webcam Focus Monitoring"
):

    duration_minutes = (
        float(focus_seconds) + float(away_seconds)
    ) / 60

    with get_connection() as conn:

        cursor = conn.execute(
            """
            INSERT INTO sessions (
                started_at,
                ended_at,
                subject,
                task,
                focus_rating,
                completed,
                notes,
                duration_minutes,
                focus_seconds,
                away_seconds,
                interruptions,
                focus_percentage
            )
            VALUES (?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?)
            """,
            (
                started_at,
                ended_at,
                subject,
                task,
                "Webcam monitoring session",
                duration_minutes,
                focus_seconds,
                away_seconds,
                interruptions,
                focus_percentage
            )
        )

        return cursor.lastrowid


def add_activity_time(source, name, seconds, session_key=""):
    from datetime import date
    safe_source = "website" if source == "website" else "app"
    safe_name = (name or "Unknown").strip()[:180] or "Unknown"
    amount = max(0.0, min(float(seconds or 0), 120.0))
    with get_connection() as conn:
        conn.execute("""
            INSERT INTO activity_usage (usage_date, session_key, source, name, seconds)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(usage_date, session_key, source, name)
            DO UPDATE SET seconds = seconds + excluded.seconds
        """, (date.today().isoformat(), session_key or "", safe_source, safe_name, amount))


def get_activity_usage(days=7, session_key=None):
    from datetime import date, timedelta
    cutoff = (date.today() - timedelta(days=max(1, min(days, 90)) - 1)).isoformat()
    with get_connection() as conn:
        if session_key is not None:
            return conn.execute("""
                SELECT source, name, SUM(seconds) AS seconds
                FROM activity_usage
                WHERE usage_date >= ? AND session_key = ?
                GROUP BY source, name
                ORDER BY seconds DESC
            """, (cutoff, session_key)).fetchall()
        return conn.execute("""
            SELECT source, name, SUM(seconds) AS seconds
            FROM activity_usage
            WHERE usage_date >= ?
            GROUP BY source, name
            ORDER BY seconds DESC
        """, (cutoff,)).fetchall()


def forget_database(path):
    _ready.discard(path)
