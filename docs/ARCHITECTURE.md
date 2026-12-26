# Smart ExamGuard — Architecture

Smart ExamGuard is a local-first Flask monolith structured with clean domain blueprints, SQLAlchemy ORM persistence (SQLite default in `instance/examguard.db`), threading-mode Flask-SocketIO, pure rule engines, and private file storage outside static roots.

## High-Level Module Map

```mermaid
flowchart TD
    Browser["Browser (Jinja + Plain CSS + Vanilla JS)"]
    MW["Flask App Factory + CSRF + Security Headers"]
    Auth["auth blueprint (Login, TOTP, Password Reset)"]
    Admin["admin blueprint (Users, Academics, Halls, Retention, Audit)"]
    Exams["exams blueprint (Question Bank, Versions, Attempts, Grading)"]
    Mon["online_monitoring blueprint + Socket.IO (threading)"]
    Halls["offline_halls blueprint (2x2 Seating, PDFs, Trace, QR)"]
    Inc["incidents blueprint (Review Lifecycle, Evidence, Collusion)"]
    Ops["reports / notifications / support blueprints"]
    DB[("SQLite (instance/examguard.db)")]
    Ev[("Private Evidence Store (instance/evidence/)")]
    Mem[("In-Memory Snapshot Cache (TTL 30s)")]

    Browser --> MW
    MW --> Auth & Admin & Exams & Mon & Halls & Inc & Ops
    Auth & Admin & Exams & Mon & Halls & Inc & Ops --> DB
    Mon --> Mem
    Mon --> Ev
    Inc --> Ev
    Halls --> Ev
```

## Authentication & Authorization Flow

```mermaid
sequenceDiagram
    participant U as User Browser
    participant A as /auth/login
    participant RL as SlidingRateLimiter
    participant DB as SQLite DB
    participant G as RBAC & Ownership Guard

    U->>A: POST credentials + CSRF (+ optional TOTP)
    A->>RL: Check lockout key (IP + identifier)
    RL-->>A: Allowed / 429 Locked
    A->>DB: Verify scrypt hash & is_active
    A->>DB: Check active attempt (flag concurrent_login if student)
    A->>DB: Write LoginHistory & AuditLog
    U->>G: Request protected route / API / Socket.IO room
    G->>DB: Verify role + teacher/invigilator/student resource scope
    G-->>U: 200 OK / 403 Forbidden / 404 Hidden
```

## Online Exam Submission & Result Flow

```mermaid
flowchart LR
    Start["Student Preflight + Consent"] --> Snap["Immutable ExamVersion Snapshot"]
    Snap --> Layout["Deterministic Shuffle (no answer keys)"]
    Layout --> Save["Autosave (idempotent revision + UTC server timer)"]
    Save --> Submit["Manual Submit OR Server Timeout Sweep"]
    Submit --> Auto["Auto-grade Objective (stable option_key)"]
    Auto --> Manual["Teacher Manual Grading (audited bounds)"]
    Manual --> Pub["Teacher Publishes Results"]
    Pub --> Vis["Student Views Own Published Result"]
```

## Monitoring Event-to-Incident Flow

```mermaid
flowchart LR
    Src["Browser Visibility/Blur / Fullscreen / Local MediaPipe / Hall Rules"] --> Val["Server Validation + Rate Limit + 30s Cooldown"]
    Val --> DB["Immutable ProctoringEvent ('needs review')"]
    Val --> Ev["Optional Single JPEG -> instance/evidence/"]
    DB --> Inc["Incident (status: needs_review)"]
    Inc --> WS["Authorized Socket.IO exam:<id>:monitors"]
    Inc --> Rev["Human Review (under_review / false_positive / escalated / resolved)"]
    Rev --> Appeal["Optional Neutral Notice -> Student Appeal"]
```

## Offline Hall Examination Flow

```mermaid
flowchart LR
    Hall["Admin Configures Hall & Seats"] --> Seat["2x2 Pattern: 2*(r%2) + (c%2) -> A/B/C/D"]
    Seat --> PDF["ReportLab PDFs (QR + Faint Watermark, NO Answer Key)"]
    Seat --> QR["Signed Exam-Scoped QR Attendance (OpenCV + Manual Fallback)"]
    PDF --> Trace["Audited Teacher-Only Trace Lookup"]
    QR --> CSV["Paper Answer CSV Import (option_key normalization)"]
    CSV --> Coll["Conservative Collusion Review (>=4 shared wrong & >=75%)"]
```

## Data & Evidence Boundary

- `app/static/` contains **only** public CSS, JS, local MediaPipe JS/WASM, and public task/tflite model binaries (no DB, no secrets, no evidence).
- `instance/examguard.db`, `instance/evidence/`, `instance/certs/`, and `instance/video_fixtures/` live outside static serving and are gitignored.
- Every evidence download verifies authentication, role, and exam scope, then writes an `AuditLog` entry.
