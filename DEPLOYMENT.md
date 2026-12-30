# Deploying ExamNova

Target architecture:

```text
Browser (anywhere)
   │
   ▼
Vercel ── frontend (React/Vite build)
   │
   │  VITE_API_URL = backend public URL
   ▼
Render ── backend (FastAPI web service)
   │
   │  DB_* env vars (host/port/user/password, DB_SSL=true)
   ▼
TiDB Cloud Serverless ── MySQL-compatible hosted database (public, TLS)
```

Anyone who opens the Vercel link signs in against the same hosted
database — no local database is involved in production. Render does
not host MySQL itself, which is why the database is a separate hosted
MySQL-compatible service (TiDB Cloud Serverless free tier below).

> Render's **free** web services spin down after ~15 minutes without
> traffic and wake on the next request (can take ~50 seconds). The
> backend's every-15-seconds auto-submission loop runs only while the
> service is awake; expired attempts are submitted as soon as it wakes
> and processes them. On a paid plan the service stays awake 24/7.

> Before deploying, push your target branch (`ui-v4`, or merge it
> into `main` first) to GitHub — both Vercel and Render deploy from
> GitHub. `backend/.env`, `.venv/` and `node_modules/` are gitignored
> — secrets are set as environment variables on each platform instead.

---

## Step 1 — Create the hosted database (TiDB Cloud, free)

1. Create a [TiDB Cloud](https://tidbcloud.com) account and a
   **Serverless** cluster (MySQL-compatible, free tier).
2. Open the cluster → **Connect**. Note down:
   - Public endpoint host (e.g. `gateway01.<region>.prod.aws.tidbcloud.com`)
   - Port: `4000`
   - Username (looks like `<cluster-id>.root`)
   - Password you set for the cluster
3. TiDB requires TLS connections — the backend config already handles
   this with `DB_SSL=true`.

> Alternative: any public MySQL host works the same way (e.g. a
> Railway MySQL service with its TCP proxy enabled, Aiven, AWS RDS).
> Just use its host/port/user/password below and set `DB_SSL=false`
> if the provider does not require TLS.

The database starts **empty** — Step 3 imports the schema and creates
the first admin.

---

## Step 2 — Deploy the backend (Render, via Blueprint)

1. Create a [Render](https://render.com) account.
2. **New → Blueprint** → select this GitHub repository. Render reads
   `render.yaml` at the repo root and creates a web service named
   `examnova-backend` (root directory `backend`, build
   `pip install -r requirements.txt`, start
   `uvicorn main:app --host 0.0.0.0 --port $PORT`, health check
   `/health`, free plan, Singapore region).
3. When prompted for the `sync: false` variables, enter:

   | Variable | Value |
   |---|---|
   | `DB_HOST` | Your TiDB public endpoint host |
   | `DB_USER` | Your TiDB username (e.g. `4xxxx.root`) |
   | `DB_PASSWORD` | Your TiDB password |
   | `AUTH_SECRET_KEY` | A long random secret. Generate one locally with: `py -3.13 -c "import secrets; print(secrets.token_urlsafe(48))"` |
   | `ALLOWED_ORIGINS` | Your Vercel URL from Step 4, e.g. `https://examnova.vercel.app` (no trailing slash). You can enter any placeholder now and update it after Step 4, then redeploy. |

   `DB_PORT` (`4000`), `DB_NAME` (`examnova`) and `DB_SSL` (`true`)
   are preset in `render.yaml`.

4. **Apply** and wait for the first deploy (several minutes). Your
   backend URL looks like `https://examnova-backend.onrender.com`.
   Check `https://<that-url>/health` → `{"status":"ok", ...}`.
   `/db-health` will only report `connected` after Step 3 creates the
   `examnova` database.

> Without Blueprint: **New → Web Service**, set Root Directory
> `backend`, Build Command `pip install -r requirements.txt`, Start
> Command `uvicorn main:app --host 0.0.0.0 --port $PORT`, and add the
> same variables manually under Environment.

---

## Step 3 — Import the schema and create the first admin

Do this once, from your PC, against the hosted database:

1. Temporarily point your **local** `backend/.env` at TiDB using the
   same values as on Render:

   ```ini
   DB_HOST=<tidb public endpoint host>
   DB_PORT=4000
   DB_NAME=examnova
   DB_USER=<tidb username>
   DB_PASSWORD=<tidb password>
   DB_SSL=true
   ```

2. Import the schema:

   ```powershell
   cd backend
   .venv\Scripts\activate
   python scripts/import_schema.py
   ```

   You should see the list of created tables (`users`, `students`,
   `exams`, …). (The schema creates the `examnova` database itself.)

3. Create the first administrator:

   ```powershell
   python scripts/create_admin.py
   ```

   Username: `admin`. Password: a strong temporary password
   (12+ characters) — it must be changed on first login. This creates
   an `ADMIN`. To also unlock **Admin Management**, promote it once:

   ```sql
   UPDATE users SET role = 'SUPER_ADMIN' WHERE username = 'admin';
   ```

   (Run this in TiDB Cloud's SQL editor, or ask the assistant to run
   it using the public endpoint from Step 1.)

4. **Restore your local `.env`** DB values afterwards if you also use
   this PC for local development against a local database — or keep
   the TiDB values to test against production data. Just be aware of
   which database you are changing.

---

## Step 4 — Deploy the frontend (Vercel)

1. Create a Vercel project importing the same GitHub repository.
2. **Root Directory**: `frontend`
   (the included `frontend/vercel.json` sets the Vite build).
3. **Environment Variables**:

   | Variable | Value |
   |---|---|
   | `VITE_API_URL` | Your Render backend URL, e.g. `https://examnova-backend.onrender.com` — **no trailing slash** |

4. Deploy. Vercel gives you a URL like
   `https://examnova.vercel.app`.

Then set the backend's `ALLOWED_ORIGINS` on Render (Step 2) to that
exact Vercel URL and redeploy the Render service (**Manual Deploy →
Deploy latest commit**) so browser calls are not blocked by CORS.

> `VITE_API_URL` is baked in at **build time**. If the backend URL
> ever changes, update the variable in Vercel and redeploy the
> frontend.

---

## Step 5 — First sign-in

1. Open your Vercel URL anywhere (your friend can too). On the free
   Render plan the first load may take ~50 seconds while the backend
   wakes up — that's expected.
2. Sign in with username `admin` and the temporary password from
   Step 3. ExamNova forces a password change on first login — set a
   proper password and continue.
3. Create students/exams from the dashboard as normal. Student
   accounts are created by admins and also start with temporary
   passwords that must be changed on first login.

## Day-to-day notes

- **Secrets** live only in platform env vars (Render, Vercel) and
  your local `backend/.env` — never commit `.env`.
- **QR codes rotated** on regeneration/download stop working for
  previously printed cards (by design).
- **Email OTP password reset** needs `SMTP_*` variables on the Render
  service (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
  `SMTP_FROM_EMAIL`, `SMTP_USE_SSL` — read by
  `backend/password_reset.py`; Gmail App Password recommended, with
  `SMTP_FROM_EMAIL` matching `SMTP_USER`, port `465` + `true` or
  port `587` + `false`). This is optional; without them the "Reset it
  by email" flow on the login page will error, while admin password
  resets in Admin Management still work.
- **Railway alternative:** if you later prefer Railway for the
  backend, `backend/railway.json` is already configured
  (start command + `/health` healthcheck). The database steps above
  stay the same.
- **Local development** still works exactly as in the main README;
  just remember which database your local `.env` points at. For a
  disposable local database that touches nothing else, MySQL in
  Docker (`mysql:8.0` on port 3307, schema auto-imported from
  `database/schema.sql`) also works well.
