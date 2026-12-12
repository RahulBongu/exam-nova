# ExamNova — Offline & Online Examination Management System

ExamNova is a full-stack academic examination management platform built with **FastAPI**, **MySQL**, and **React (Vite)**. It unifies offline hall operations (room provisioning, capacity-aware seating allocation, QR pass generation & gate check-in) with online MCQ examination delivery, automatic expiry submission, result publication, and performance analytics.

## Core Capabilities

- **Role-Based Access Control:** `SUPER_ADMIN`, `ADMIN`, and `STUDENT` roles backed by Argon2 password hashing, versioned JWT tokens, mandatory temporary-password rotation, and 6-digit email OTP password recovery.
- **Academic Setup:** Student directory (CRUD + password reset), exam scheduling (`ONLINE` / `OFFLINE`), room management with automatic seat generation, and single/bulk exam registrations.
- **Offline Hall Operations:** Automated seating allocation, PDF seating charts, cryptographic QR pass generation (PNG / ZIP / print sheet), and camera/image/manual QR verification that records attendance.
- **Online Assessment & Grading:** MCQ Question Bank (create, edit, delete, bulk JSON import), distraction-free student exam workbench with server-synced countdown timer, auto-save, background auto-submission on exam expiry, and controlled result publication.
- **Analytics & Reporting:** Institution-wide pass/submission rates, exam-wise breakdowns, individual student drilldowns, and CSV/PDF exports.

## Project Structure

```text
ExamNova/
├── backend/
│   ├── main.py              # FastAPI app, routers, CORS, auto-submission lifespan loop
│   ├── database.py          # SQLAlchemy engine & DB health check
│   ├── schema.sql           # MySQL 8.0 schema
│   ├── .env.example         # Environment variable template
│   ├── auth.py              # Login, JWT verification, RBAC, password change
│   ├── password_reset.py    # 6-digit email OTP password reset
│   ├── admins.py            # Super-admin account provisioning & resets
│   ├── students.py          # Student CRUD & profile
│   ├── exams.py             # Examination scheduling CRUD
│   ├── rooms.py             # Room & seat provisioning CRUD
│   ├── registrations.py     # Single & bulk registrations + student portal status
│   ├── seating.py           # Offline seating allocation & clearing
│   ├── qr_codes.py          # QR generation, status & verification
│   ├── attendance.py        # Attendance tracking & corrections
│   ├── questions.py         # MCQ question bank & bulk import
│   ├── exam_attempts.py     # Online exam attempts, scoring & result publication
│   ├── auto_submission.py   # Background auto-submit for expired online exams
│   ├── analytics.py         # Performance & attendance analytics
│   └── tests/               # Backend test suite
└── frontend/
    ├── index.html
    ├── package.json
    └── src/
        ├── api.js           # REST API client
        ├── auth.js          # Session token helpers
        ├── App.jsx          # Portal shell & routing
        ├── styles/app.css   # Institutional slate design system
        ├── components/ui/   # Reusable tables, modals, badges, alerts
        └── pages/           # Auth, Admin, and Student views
```

## Setup & Running Locally

### 1. Database
Create the MySQL schema using [backend/schema.sql](backend/schema.sql):
```bash
mysql -u root -p < backend/schema.sql
```

### 2. Backend
```bash
cd backend
cp .env.example .env   # Fill in DB credentials, AUTH_SECRET_KEY, and SMTP settings
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.
