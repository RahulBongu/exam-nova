# ExamNova

ExamNova is an examination management system that supports **offline** (exam-hall) and **online** (timed MCQ in the browser) examinations in one place.

- **Offline flow:** students → registrations → automatic seating allocation → per-student QR cards → QR/manual attendance marking and correction.
- **Online flow:** a question bank per exam → timed student attempts with saved answers → automatic marking on submit (including auto-submission after the exam ends) → admin-controlled result publication → performance analytics.
- **Accounts & security:** JWT login with role-based access (`SUPER_ADMIN`, `ADMIN`, `STUDENT`), Argon2-hashed passwords, temporary forced-change passwords, expiring sessions, and an email-OTP password-reset flow.

## Project structure

```text
ExamNova/
├── backend/                 # FastAPI API (Python)
│   ├── main.py              # app factory, router wiring, auto-submission loop
│   ├── auth.py              # login, JWT, role checks
│   ├── admins.py            # admin account management (SUPER_ADMIN)
│   ├── password_reset.py    # email OTP password reset
│   ├── students.py exams.py rooms.py registrations.py
│   ├── seating.py           # offline seat allocation
│   ├── qr_codes.py          # QR issuing (list + ZIP download) and verification
│   ├── attendance.py
│   ├── questions.py         # question bank
│   ├── exam_attempts.py     # online attempts, marking, results publication
│   ├── analytics.py         # student performance analytics
│   ├── auto_submission.py   # expires IN_PROGRESS attempts every 15s
│   ├── scripts/             # CLI utilities: create/change/reset admin passwords
│   ├── requirements.txt
│   └── .env.example         # copy to .env and fill in local values
├── frontend/                # React 19 + Vite single-page app
│   └── src/
│       ├── App.jsx          # shell: auth gate, navigation, admin/student layouts
│       ├── api.js           # API client for every backend endpoint
│       ├── auth.js          # login/session helpers
│       ├── config.js        # API base URL (VITE_API_URL)
│       ├── components/      # shared table/stat components + SVG icons
│       ├── pages/admin/     # dashboard, students, exams, rooms, ...
│       └── pages/student/   # my examinations, online exam, results, profile
└── database/
    └── schema.sql           # MySQL schema (fresh installs; see notes inside)
```

## Running locally

### Backend

Requirements: Python 3.11+, MySQL 8+ with an `examnova` database.

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows; on macOS/Linux use .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env        # then edit values (DB creds + AUTH_SECRET_KEY + mail)
uvicorn main:app --reload --port 8000
```

Health checks: `GET /health`, `GET /db-health`. Interactive API docs: `http://127.0.0.1:8000/docs`.

Create the first administrator (promote to `SUPER_ADMIN` afterwards in the `users` table):

```bash
python scripts/create_admin.py
```

> Fresh database? Import `database/schema.sql`, seed at least one room plus its seats (see the notes at the top of that file), then create the admin above.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Runs on `http://localhost:5173` and talks to the backend at `http://127.0.0.1:8000` by default (override with `VITE_API_URL` in a `frontend/.env` file).

## Roles

| Role | Can do |
|---|---|
| `SUPER_ADMIN` | Everything admins can, plus Admin Management (create admins, reset passwords) |
| `ADMIN` | Students, exams, rooms, registrations, seating, QR codes/verification, attendance, question bank, results publication, analytics |
| `STUDENT` | Own profile and registrations, sit online exams, view published results |

## Deployment

Production target: frontend on **Vercel**, backend on **Render**,
hosted **MySQL** (TiDB Cloud Serverless). The backend reads
`DATABASE_URL` (or the `DB_*` variables), `DB_SSL` and `ALLOWED_ORIGINS`
from environment variables, and the frontend reads `VITE_API_URL`.
See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the step-by-step guide,
including importing `database/schema.sql` into the hosted database and
creating the first admin account.

## Notes

- QR tokens are rotated every time codes are generated/downloaded; previously printed cards for that exam stop working after regeneration.
- Online results are computed from the student's **latest** attempt per exam (used by analytics too).
- The `smtp_*` variables in older `.env` files are unused; mail settings use the `MAIL_*` variables in `.env.example`.
