"""Google sign-in, app tokens, profiles and saved user data."""
import hashlib, os, secrets, sqlite3, time
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

BASE = Path(__file__).resolve().parent
if (BASE / ".env").exists():
    for line in (BASE / ".env").read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.startswith("#"):
            os.environ.setdefault(*[p.strip().strip("\"'") for p in line.split("=", 1)])
CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")  # empty = local guest mode
current_user: ContextVar[str] = ContextVar("current_user", default="")

@contextmanager
def db():
    (BASE / "data").mkdir(exist_ok=True)
    c = sqlite3.connect(BASE / "data" / "accounts.db", timeout=30)
    try:
        c.execute("PRAGMA busy_timeout=30000")
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript("""CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT,name TEXT,picture TEXT,goal INTEGER DEFAULT 180);
        CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,user_id TEXT,expires REAL);
        CREATE TABLE IF NOT EXISTS state(user_id TEXT,key TEXT,value TEXT,PRIMARY KEY(user_id,key));""")
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()

def _hash(t): return hashlib.sha256(t.encode()).hexdigest()

def login(credential):
    from google.auth.transport import requests
    from google.oauth2 import id_token
    i = id_token.verify_oauth2_token(credential, requests.Request(), CLIENT_ID, clock_skew_in_seconds=30)
    if not i.get("email_verified"):
        raise ValueError("Google account email is not verified")
    token = secrets.token_urlsafe(48)
    with db() as c:
        c.execute("INSERT INTO users(id,email,name,picture) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,picture=excluded.picture",
                  (i["sub"], i.get("email", ""), i.get("name", ""), i.get("picture", "")))
        c.execute("INSERT INTO tokens VALUES(?,?,?)", (_hash(token), i["sub"], time.time() + 30 * 86400))
    return token

def user_for(token):
    if not CLIENT_ID:
        return ""
    with db() as c:
        row = c.execute("SELECT user_id FROM tokens WHERE hash=? AND expires>?", (_hash(token or ""), time.time())).fetchone()
    return row[0] if row else None

def logout(token):
    with db() as c:
        c.execute("DELETE FROM tokens WHERE hash=?", (_hash(token),))

def profile(uid):
    with db() as c:
        r = c.execute("SELECT email,name,picture,goal FROM users WHERE id=?", (uid,)).fetchone()
    values = r or ("", "Guest", "", 180)
    return {"email": values[0] or "", "name": values[1] or "Guest", "picture": values[2] or "", "goal": values[3] or 180}

def update_profile(uid, name, goal):
    with db() as c:
        c.execute("INSERT INTO users(id,name,goal) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,goal=excluded.goal", (uid, name, goal))

def get_state(uid):
    with db() as c:
        return dict(c.execute("SELECT key,value FROM state WHERE user_id=?", (uid,)).fetchall())

def put_state(uid, values):
    with db() as c:
        c.executemany("INSERT OR REPLACE INTO state VALUES(?,?,?)", [(uid, k, v) for k, v in values.items()])


def delete_user(uid):
    with db() as c:
        for table, column in (("users", "id"), ("tokens", "user_id"), ("state", "user_id")):
            c.execute(f"DELETE FROM {table} WHERE {column}=?", (uid,))
