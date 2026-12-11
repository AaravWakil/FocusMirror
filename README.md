# Focus Mirror — Figma frontend + Python backend

This project combines the supplied Figma Make React frontend with the existing Focus Mirror Python modules.

## Architecture

- `frontend/`: React 19, TypeScript, Vite, Tailwind CSS and the original Figma Make layout.
- `backend/`: FastAPI API, existing focus tracker, OpenCV face detection, sensor integration and SQLite persistence.
- `backend/data/focus_mirror.db`: the supplied SQLite database is retained. The database initializer adds missing monitoring columns when needed.

## Requirements

- Python 3.10+
- Node.js 20.19+ (or 22.12+) and npm
- A webcam for live monitoring
- Windows users: use the commands below in PowerShell or Command Prompt.

## Start the app

On Windows, double-click `start_focusmirror.bat` to open both services in separate terminal windows. Keep both windows open. The manual two-terminal setup is below.

### Manual setup (two terminals)

### Terminal 1 — Python API

```bash
cd backend
python -m venv .venv
# Windows:
.venv\\Scripts\\activate
# macOS/Linux:
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

API health check: http://127.0.0.1:8000/api/health  
Interactive API docs: http://127.0.0.1:8000/docs

### Terminal 2 — Figma React frontend

```bash
cd frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal (this Figma Make project is configured for http://localhost:8443).

By default, Vite proxies `/api` and `/ws` to `http://127.0.0.1:8000`, avoiding browser CORS preflight issues. If you intentionally run the backend elsewhere, create `frontend/.env` from `.env.example` and set `VITE_API_BASE_URL` before starting Vite.

## Connected functionality

| Frontend area | Python integration |
|---|---|
| Dashboard metrics and recent sessions | `GET /api/dashboard` |
| Manual focus session save | `POST /api/sessions` |
| Recent history | `GET /api/sessions` |
| Webcam focus monitor | `WS /ws/focus` |
| App usage summary | `GET /api/activity/summary` |
| Foreground Windows app | `GET /api/activity/foreground` |
| Website/app activity heartbeats | `POST /api/activity/heartbeat` |
| Session active/paused/stopped state | `POST /api/tracking/state` |
| Live face-presence/focus metrics | OpenCV + `FocusTracker` over `WS /ws/focus` |
| Study room presence, chat and shared timer | `WS /ws/rooms/{room_code}` |
| Environment refresh | `POST /api/environment/read` |
| Environment history | `GET /api/environment/history` |
| Snapshot persistence | `POST /api/snapshots` |
| SQLite | Existing `database.py` and `data/focus_mirror.db` |

## Webcam privacy and operation

The browser asks for webcam permission. While the webcam is on, it sends reduced-size JPEG frames to the configured Python backend (your computer during local use, or the deployed server when using the public site). OpenCV detects whether a face is present; the tracker estimates present/away time and interruptions. The backend does not save the video stream. When the camera is stopped or the WebSocket disconnects, the monitoring summary is saved to SQLite if it ran for at least one second.

Face presence is only an availability signal; it cannot determine whether someone is truly concentrating.

Snapshots are sent to the local backend and saved in `backend/snapshots/`. They are not sent to a cloud service by this project.

## New features

- Six colour schemes (Violet, Ocean Blue, Forest, Rose, Sunset and Aqua) are available from the palette button in the top bar. The choice is saved in this browser.
- Focus sessions can be paused and resumed. The session timer and activity collection pause together; the webcam tracker receives pause/resume signals as well.
- The Webcam page includes a reaction test, memory-match game and breathing reset for short breaks.
- Desktop app activity is sampled once per second by the local Python backend on Windows while a focus session is active. It records foreground process names, not keystrokes or window contents.
- Website tracking is provided by the optional Chrome extension in `frontend/extension`. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the `frontend/extension` folder. It records active website domains only while Focus Mirror reports an active session, in 30-second increments. It does not record page contents or browsing history outside a running session.
- Activity totals are stored locally in SQLite and grouped by focus session in the Websites & apps section. These are approximate foreground-time estimates, not forensic usage records.

## ESP32

The Environment page currently calls the existing sensor module in simulator mode. For an ESP32, select/configure its serial port in the API request (the default legacy module uses `COM3`). The ESP32 must send one JSON line containing at least `lux`, and optionally `motion`, at 115200 baud.

## Notes / known boundaries

- The Figma frontend's visual layout, responsive navigation, theme switcher, cards, and snapshot UI are preserved.
- Placeholder sample statistics have been replaced with database-backed values. Empty databases show empty/zero states instead of invented sample activity.
- The current daily chart is based on the latest seven calendar days of webcam monitoring sessions. Manual sessions are saved and included in the study totals.
- Streak calculation, editable user profiles, and a configurable daily goal are not represented in the supplied Python database; the frontend does not pretend those are persisted features.
- The original Streamlit `app.py` and standalone utilities are retained as legacy/reference code. The supported integrated UI is the React frontend.

## Focus Studio upgrades (balanced release)

The Focus Studio area is linked from the left navigation and adds the following local-first features without introducing new frontend packages:

- **XP, levels and achievements:** calculated from recorded study minutes, journal entries and completed planner tasks. Progress is derived from actual stored activity, not sample scores.
- **Planner and timetable:** add dated study tasks, estimate minutes, mark tasks complete or delete them. Planner data is saved in this browser's local storage.
- **Analytics, heatmap and calendar:** an 84-day activity heatmap, month navigation, and a study streak calculated from saved session dates.
- **Smart Pomodoro:** configurable 15/25/45/50-minute focus cycles with five-minute breaks, pause and reset controls, animated progress ring and completion celebration.
- **Journal and session review:** journal entries and per-session review notes are saved locally in the browser. Session duration, focus/away time and interruption metrics come from the backend history.
- **Distraction limits:** configurable warning thresholds for currently tracked sites/apps. FocusMirror displays when a threshold is reached; it does not silently block applications or browser tabs.
- **Ambient atmosphere:** locally generated rain-like and brown-noise ambience using the browser Audio API. No audio stream is downloaded.
- **Live study rooms:** ephemeral WebSocket rooms broadcast participant presence and XP, a shared 25-minute timer, and room chat to connected participants. Chat and room state are held in server memory only; they are not retained after everyone leaves or the backend restarts. No account system or permanent room history is created. With the default `127.0.0.1` backend binding, rooms are for this computer only. The public Render deployment can connect users through its shared backend, but this unauthenticated room feature should only be used with people you trust. Do not expose a self-hosted development server to the public internet.
- **Daily/weekly challenges:** progress is calculated from real sessions and completed planner tasks.
- **Visual upgrades:** animated page entrance, gradient accent header, animated timer ring, celebration banner, existing six accent palettes, and browser full-screen mode. Reduced-motion preferences are respected.

### Data and feature boundaries

The planner, journal, session-review notes, and distraction warning thresholds are stored in browser local storage, so they remain in the same browser profile and are not automatically synced to another device. XP and achievements are recalculated from the available backend history plus local planner/journal data. Live room scores exist only while participants are connected. The webcam still uses the existing face-presence tracker: face presence is an availability proxy and cannot prove attention or comprehension. Distraction thresholds are warnings, not operating-system or browser-level blocking.

### Verification performed for this release

- Python backend module compiles successfully.
- Backend smoke checks pass for API health, foreground-app route, room joining, participant presence, chat and shared timer updates.
- Focus tracker unit tests pass for focus/away accumulation and pause handling.
- The updated React/TypeScript source passes TypeScript TSX transpilation (syntax check).
- A full Vite production build could not be run in the packaging environment because npm registry access timed out. On the target Windows computer, run `npm install` in `frontend`, then `npm run build` to perform the full dependency-backed build.


## Cloud deployment: website and desktop activity tracking

The Chrome extension can report active website domains to the deployed backend. Reload the unpacked extension after updating it, sign in to the deployed FocusMirror site, and keep the extension enabled. In `chrome://extensions`, check that the extension has access to `focusmirror-frontend.onrender.com`. It records domains only while a FocusMirror session is active.

A cloud server cannot inspect applications running on your Windows computer. For desktop app names, run the included local companion: copy the bearer token for your signed-in FocusMirror session from the browser's local storage key `fm-token`, then launch `start_desktop_tracker.bat` and paste the token when prompted. The companion sends foreground process names only while a session is active. It does not capture window contents, keystrokes, or screenshots. Keep the token private; stop the companion when finished.

## Google accounts and durable profiles

Set `GOOGLE_CLIENT_ID` in the backend Render service environment and add `https://focusmirror-frontend.onrender.com` as an authorised JavaScript origin in Google Cloud OAuth settings. The frontend must be rebuilt/redeployed after frontend environment changes. Mount a persistent Render disk at the backend data directory (`backend/data`) so account profiles, tokens, sessions and saved preferences survive service restarts/redeploys. Without a persistent disk, SQLite data on the Render filesystem may be lost.

The profile and saved planner/journal/preferences are scoped to the signed-in Google account. Study sessions and activity history are stored in that account's private SQLite database.
