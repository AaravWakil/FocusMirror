# Google sign-in setup
1. Google Cloud Console > APIs & Services > Credentials > Create OAuth client ID (Web application).
2. Add authorised JavaScript origins: http://localhost and http://localhost:8443 (not 127.0.0.1; and your deployed frontend URL).
3. Copy backend/.env.example to backend/.env and set GOOGLE_CLIENT_ID=<your client id>.
4. cd backend && pip install -r requirements.txt, then start as before.
Without a client ID the app runs in local guest mode. Reload the Chrome extension after updating.

Deploying: set GOOGLE_CLIENT_ID (otherwise everyone shares guest data), set TZ=Asia/Kolkata,
and use a persistent disk for backend/data or accounts are lost on redeploy.
