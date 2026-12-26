# Smart ExamGuard — Database Schema

SQLite is the default local database (`instance/examguard.db`) managed with Flask-SQLAlchemy and Alembic/Flask-Migrate. Schema types remain PostgreSQL-compatible. Foreign keys are enforced via `PRAGMA foreign_keys=ON`.

## Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o| TEACHER_PROFILES : has
    USERS ||--o| STUDENT_PROFILES : has
    DEPARTMENTS ||--o{ ACADEMIC_CLASSES : contains
    DEPARTMENTS ||--o{ SUBJECTS : contains
    ACADEMIC_CLASSES ||--o{ STUDENT_ENROLLMENTS : has
    USERS ||--o{ STUDENT_ENROLLMENTS : enrolls
    USERS ||--o{ TEACHER_ASSIGNMENTS : assigned
    ACADEMIC_CLASSES ||--o{ TEACHER_ASSIGNMENTS : scope
    SUBJECTS ||--o{ TEACHER_ASSIGNMENTS : scope
    SUBJECTS ||--o{ QUESTIONS : categorizes
    QUESTIONS ||--o{ QUESTION_OPTIONS : defines
    EXAMINATIONS ||--o{ EXAM_QUESTIONS : includes
    EXAMINATIONS ||--o{ EXAM_ASSIGNMENTS : assigns
    EXAMINATIONS ||--o{ EXAM_VERSIONS : snapshots
    EXAMINATIONS ||--o{ EXAM_ATTEMPTS : records
    EXAM_ATTEMPTS ||--o{ ATTEMPT_ANSWERS : stores
    EXAM_ATTEMPTS ||--o| RESULTS : yields
    EXAMINATIONS ||--o{ PROCTORING_EVENTS : logs
    EVIDENCE_FILES ||--o{ PROCTORING_EVENTS : attaches
    EXAMINATIONS ||--o{ INCIDENTS : tracks
    INCIDENTS ||--o{ INCIDENT_EVENTS : links
    INCIDENTS ||--o{ INCIDENT_REVIEWS : appends
    INCIDENTS ||--o{ STUDENT_APPEALS : receives
    EXAM_HALLS ||--o{ HALL_SEATS : lays_out
    EXAM_HALLS ||--o{ CAMERA_SOURCES : monitors
    EXAMINATIONS ||--o{ SEAT_ASSIGNMENTS : places
    PAPER_VERSIONS ||--o{ PAPER_TRACE_CODES : traces
    EXAMINATIONS ||--o{ ATTENDANCE_RECORDS : checks_in
```

## Key Relational Constraints & Invariants

| Table | Constraint | Purpose |
|---|---|---|
| `users` | `CHECK role IN ('admin','teacher','student')` | Enforce exactly three roles |
| `users` | `UNIQUE(email)`, `UNIQUE(username)` | Unique login identifiers |
| `student_enrollments` | `UNIQUE(student_user_id, class_id)` | Prevent duplicate enrollments |
| `teacher_assignments` | `UNIQUE(teacher_user_id, class_id, subject_id)` | Clean least-privilege scope |
| `question_options` | `UNIQUE(option_key)` | Stable UUID key used for shuffling, scoring & collusion |
| `exam_attempts` | `UNIQUE(exam_id, student_user_id)` | Strictly one attempt per student per exam |
| `attempt_answers` | `UNIQUE(attempt_id, question_id)` | Safe idempotent autosave upsert |
| `results` | `UNIQUE(exam_id, student_user_id)` | One canonical result row |
| `seat_assignments` | `UNIQUE(exam_id, seat_id)`, `UNIQUE(exam_id, student_user_id)`, `UNIQUE(qr_token)` | Bijective seating & unique QR token |
| `paper_trace_codes` | `UNIQUE(trace_code)` | Unambiguous anti-leak tracing |
| `attendance_records` | `UNIQUE(exam_id, student_user_id, event_kind)` | Prevent duplicate check-in/check-out |

All timestamps are stored as UTC (`datetime.now(timezone.utc)`).
