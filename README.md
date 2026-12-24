# Focus Mirror — Figma frontend + Python backend

This project combines the supplied Figma Make React frontend with the existing Focus Mirror Python modules.

## Architecture

- `frontend/`: React 19, TypeScript, Vite, Tailwind CSS and the original Figma Make layout.
- `backend/`: FastAPI API, existing focus tracker, OpenCV face detection, sensor integration and SQLite persistence.
- `backend/data/`: SQLite account and study databases are created automatically at first launch. Do not place private database files in the source ZIP or commit them to Git.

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
| Snapshot persistence | `POST /api/snapshots` |
| SQLite | Existing `database.py` and `data/focus_mirror.db` |

## Webcam privacy and operation

The browser asks for webcam permission and runs face/eye-presence detection locally with MediaPipe. It sends only `present` / `away` signals to the backend over the authenticated WebSocket; it does not stream webcam frames to Render. The backend accumulates face-presence time, away time and interruptions. When the camera is stopped or the WebSocket disconnects, the monitoring summary is saved to the signed-in user’s SQLite database if monitoring ran for at least one second. A face/eye-presence signal is only a rough availability proxy, not proof of attention.

Face presence is only an availability signal; it cannot determine whether someone is truly concentrating.

Snapshots are uploaded only when the user explicitly uses the snapshot action. They are stored under `backend/data/snapshots/` and are not part of the continuous webcam tracking stream.

## New features

- Six colour schemes (Violet, Ocean Blue, Forest, Rose, Sunset and Aqua) are available from the palette button in the top bar. The choice is saved in this browser.
- Focus sessions can be paused and resumed. The session timer and activity collection pause together; the webcam tracker receives pause/resume signals as well.
- The Webcam page includes a reaction test, memory-match game and breathing reset for short breaks.
- Desktop app activity is sampled by the optional Windows desktop companion (`start_desktop_tracker.bat`) while a focus session is active. It sends foreground process names to the cloud API; the Render server itself cannot inspect apps running on your PC. It does not send keystrokes or window contents.
- Website tracking is provided by the optional Chrome extension in `frontend/extension`. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the `frontend/extension` folder. It records active website domains only while Focus Mirror reports an active session, in 30-second increments. It does not record page contents or browsing history outside a running session.
- Activity totals are stored locally in SQLite and grouped by focus session in the Websites & apps section. These are approximate foreground-time estimates, not forensic usage records.

## Environment sensor integration

The current React release does not expose an environment-sensor page or ESP32 API routes. Sensor database helpers are retained for future integration, but no live sensor readings are collected by this release.

## Notes / known boundaries

- The Figma frontend's visual layout, responsive navigation, theme switcher, cards, and snapshot UI are preserved.
- Placeholder sample statistics have been replaced with database-backed values. Empty databases show empty/zero states instead of invented sample activity.
- The current daily chart is based on the latest seven calendar days of webcam monitoring sessions. Manual sessions are saved and included in the study totals.
- Streak calculation, editable user profiles, and a configurable daily goal are not represented in the supplied Python database; the frontend does not pretend those are persisted features.
- The original Streamlit `app.py` and standalone utilities are retained as legacy/reference code. The supported integrated UI is the React frontend.

## Focus Studio upgrades (balanced release)

The Focus Studio area is linked from the left navigation and adds the following local-first features without introducing new frontend packages:

- **XP, levels and achievements:** calculated from recorded study minutes, journal entries and completed planner tasks. Progress is derived from actual stored activity, not sample scores.
- **Planner and timetable:** add dated study tasks, estimate minutes, mark tasks complete or delete them. Planner data is stored in browser local storage and synced to the signed-in account.
- **Analytics, heatmap and calendar:** an 84-day activity heatmap, month navigation, and a study streak calculated from saved session dates.
- **Smart Pomodoro:** configurable 15/25/45/50-minute focus cycles with five-minute breaks, pause and reset controls, animated progress ring and completion celebration.
- **Journal and session review:** journal entries, per-session review notes and warning thresholds are stored in browser local storage and synced to the signed-in account. Session duration, focus/away time and interruption metrics come from backend history.
- **Distraction limits:** configurable warning thresholds for currently tracked sites/apps. FocusMirror displays when a threshold is reached; it does not silently block applications or browser tabs.
- **Ambient atmosphere:** locally generated rain-like and brown-noise ambience using the browser Audio API. No audio stream is downloaded.
- **Live study rooms:** authenticated WebSocket rooms broadcast participant presence and XP, a shared timer, and room chat to connected participants. Room presence, timer and chat are held in server memory only; they reset after everyone leaves or the backend restarts. Room history is not permanently stored.
- **Daily/weekly challenges:** progress is calculated from real sessions and completed planner tasks.
- **Visual upgrades:** animated page entrance, gradient accent header, animated timer ring, celebration banner, existing six accent palettes, and browser full-screen mode. Reduced-motion preferences are respected.

### Data and feature boundaries

The planner, journal, session-review notes, and distraction warning thresholds are cached in browser local storage and synchronized to the signed-in account through `/api/state`. They should be restored when signing in on another device. XP and achievements are recalculated from backend history plus the synced planner/journal data. Theme/accent preferences remain browser-local. Live room scores exist only while participants are connected. The webcam still uses the existing face-presence tracker: face presence is an availability proxy and cannot prove attention or comprehension. Distraction thresholds are warnings, not operating-system or browser-level blocking.

### Verification performed for this release

- Python backend modules compile successfully.
- Backend smoke checks pass for API health, guest profile/state, dashboard, sessions, activity summary and tracking status.
- Focus tracker unit tests pass for focus/away accumulation, grace-period handling and pause handling.
- A full Vite production build could not be run in the packaging environment because npm dependency installation timed out. On the target Windows computer, run `npm ci` in `frontend`, then `npm run build` to perform the full dependency-backed build.


## Cloud deployment: website and desktop activity tracking

The Chrome extension can report active website domains to the deployed backend. Reload the unpacked extension after updating it, sign in to the deployed FocusMirror site, and keep the extension enabled. In `chrome://extensions`, check that the extension has access to `focusmirror-frontend.onrender.com`. It records domains only while a FocusMirror session is active.

A cloud server cannot inspect applications running on your Windows computer. For desktop app names, run the included local companion: copy the bearer token for your signed-in FocusMirror session from the browser's local storage key `fm-token`, then launch `start_desktop_tracker.bat` and paste the token when prompted. The companion sends foreground process names only while a session is active. It does not capture window contents, keystrokes, or screenshots. Keep the token private; stop the companion when finished.

## Render deployment configuration

For the Render frontend/static-site service, set this build environment variable and trigger a new deploy:

```text
VITE_API_BASE_URL=https://focusmirror-rrdw.onrender.com
```

The Vite proxy is for local development only; without this variable, a separately hosted frontend will send API requests to its own origin and the backend connection will fail. The backend CORS allowlist includes `https://focusmirror-frontend.onrender.com`.

## Google accounts and durable profiles

Set `GOOGLE_CLIENT_ID` in the backend Render service environment and add `https://focusmirror-frontend.onrender.com` as an authorised JavaScript origin in Google Cloud OAuth settings. The frontend must be rebuilt/redeployed after frontend environment changes. Mount a persistent Render disk at the backend data directory (`backend/data`) so account profiles, tokens, sessions and saved preferences survive service restarts/redeploys. Without a persistent disk, SQLite data on the Render filesystem may be lost.

The profile and saved planner/journal/preferences are scoped to the signed-in Google account. Study sessions and activity history are stored in that account's private SQLite database.


## Render persistence — required for reliable accounts

The backend stores account tokens, profiles, synced preferences, sessions, activity and snapshots in SQLite/files under `backend/data/`. Render's ordinary service filesystem is ephemeral. In the Render backend service, add a **Persistent Disk** and mount it at:

```text
/opt/render/project/src/backend/data
```

Keep the service Root Directory blank (repository root) when using the existing start command `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT`. If the Root Directory is set to `backend`, remove the `cd backend &&` prefix from the start command and mount the disk at the corresponding absolute `backend/data` path shown by Render. A persistent disk may require a paid Render service plan. Do not delete or recreate the disk when redeploying; it contains user data.

SQLite connections use a 30-second busy timeout and WAL mode to reduce transient lock errors during simultaneous requests. This does not replace the persistent disk requirement.
