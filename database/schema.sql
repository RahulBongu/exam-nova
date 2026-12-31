-- =====================================================================
-- ExamNova database schema (MySQL 8+)
-- ---------------------------------------------------------------------
-- Reconstructed from the backend's SQL so the project can be set up
-- from scratch. If you already have a working `examnova` database,
-- you do NOT need to run this — it is a reference for fresh installs.
--
-- Setup:
--   1. CREATE DATABASE examnova CHARACTER SET utf8mb4;
--   2. mysql -u <user> -p examnova < schema.sql
--   3. Copy backend/.env.example values into backend/.env
--   4. Create the first SUPER_ADMIN:
--        cd backend && python scripts/create_admin.py
--      (then promote that user to SUPER_ADMIN in the users table,
--       or use scripts/reset_super_admin.py on an existing account)
--   5. Seed rooms and seats (seating allocation needs seat rows):
--        INSERT INTO rooms (room_name, capacity) VALUES ('Room A', 30);
--        INSERT INTO seats (room_id, seat_number)
--          SELECT LAST_INSERT_ID(), n FROM (
--            SELECT 1 n UNION SELECT 2 UNION SELECT 3 ... -- up to capacity
--          ) numbers;
-- =====================================================================

CREATE DATABASE IF NOT EXISTS examnova
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE examnova;

-- ---------------------------------------------------------------------
-- Students: academic record, linked 1:1 to a STUDENT user account
-- (created before users so the foreign key stays inline and re-runnable)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
    student_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    register_number VARCHAR(30) NOT NULL,
    full_name       VARCHAR(100) NOT NULL,
    email           VARCHAR(150) NULL DEFAULT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id),
    UNIQUE KEY uq_students_register_number (register_number),
    UNIQUE KEY uq_students_email (email)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Users: every login account (admins and students)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id                       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    username                      VARCHAR(100) NOT NULL,
    password_hash                 VARCHAR(255) NOT NULL,
    role                          ENUM('SUPER_ADMIN', 'ADMIN', 'STUDENT') NOT NULL,
    student_id                    BIGINT UNSIGNED NULL DEFAULT NULL,
    full_name                     VARCHAR(100) NULL DEFAULT NULL,
    email                         VARCHAR(150) NULL DEFAULT NULL,
    must_change_password          TINYINT(1) NOT NULL DEFAULT 0,
    temporary_password_expires_at DATETIME NULL DEFAULT NULL,
    token_version                 INT NOT NULL DEFAULT 0,
    created_at                    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_users_username (username),
    UNIQUE KEY uq_users_email (email),
    KEY idx_users_student_id (student_id),
    CONSTRAINT fk_users_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Exams: OFFLINE (hall) or ONLINE (MCQ in browser)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
    exam_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_name         VARCHAR(150) NOT NULL,
    subject           VARCHAR(100) NOT NULL,
    exam_date         DATE NOT NULL,
    start_time        TIME NOT NULL,
    end_time          TIME NOT NULL,
    mode              ENUM('OFFLINE', 'ONLINE') NOT NULL,
    results_published TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (exam_id),
    KEY idx_exams_date (exam_date, start_time)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Rooms and seats (offline exams)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rooms (
    room_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    room_name VARCHAR(100) NOT NULL,
    capacity  INT NOT NULL,
    PRIMARY KEY (room_id)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS seats (
    seat_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    room_id     BIGINT UNSIGNED NOT NULL,
    seat_number VARCHAR(32) NOT NULL,
    PRIMARY KEY (seat_id),
    UNIQUE KEY uq_seats_room_number (room_id, seat_number),
    CONSTRAINT fk_seats_room
        FOREIGN KEY (room_id) REFERENCES rooms (room_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Registrations: which students sit which exam
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_registrations (
    registration_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id         BIGINT UNSIGNED NOT NULL,
    student_id      BIGINT UNSIGNED NOT NULL,
    registered_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (registration_id),
    UNIQUE KEY uq_registrations_exam_student (exam_id, student_id),
    CONSTRAINT fk_registrations_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_registrations_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Seating assignments (offline only)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS seating_assignments (
    assignment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id       BIGINT UNSIGNED NOT NULL,
    student_id    BIGINT UNSIGNED NOT NULL,
    room_id       BIGINT UNSIGNED NOT NULL,
    seat_id       BIGINT UNSIGNED NOT NULL,
    assigned_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (assignment_id),
    UNIQUE KEY uq_seating_exam_student (exam_id, student_id),
    UNIQUE KEY uq_seating_exam_seat (exam_id, seat_id),
    CONSTRAINT fk_seating_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_seating_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_seating_room
        FOREIGN KEY (room_id) REFERENCES rooms (room_id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_seating_seat
        FOREIGN KEY (seat_id) REFERENCES seats (seat_id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- QR credentials: only the SHA-256 hash of each student's token is
-- stored. Regenerating rotates the token (previous cards invalidate).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_credentials (
    qr_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id    BIGINT UNSIGNED NOT NULL,
    student_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    is_active  TINYINT(1) NOT NULL DEFAULT 1,
    expires_at DATETIME NULL DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (qr_id),
    UNIQUE KEY uq_qr_exam_student (exam_id, student_id),
    UNIQUE KEY uq_qr_token_hash (token_hash),
    CONSTRAINT fk_qr_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_qr_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Attendance: one row per student per exam (QR scan or manual)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
    attendance_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id            BIGINT UNSIGNED NOT NULL,
    student_id         BIGINT UNSIGNED NOT NULL,
    checked_in_at      DATETIME NULL DEFAULT NULL,
    verification_method VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    attendance_status  VARCHAR(20) NOT NULL DEFAULT 'PRESENT',
    PRIMARY KEY (attendance_id),
    UNIQUE KEY uq_attendance_exam_student (exam_id, student_id),
    CONSTRAINT fk_attendance_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attendance_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Questions (online exams): MCQ with a single correct option A-D
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS questions (
    question_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id       BIGINT UNSIGNED NOT NULL,
    question_text TEXT NOT NULL,
    option_a      VARCHAR(500) NOT NULL,
    option_b      VARCHAR(500) NOT NULL,
    option_c      VARCHAR(500) NOT NULL,
    option_d      VARCHAR(500) NOT NULL,
    correct_option CHAR(1) NOT NULL,
    marks         DECIMAL(6, 2) NOT NULL DEFAULT 1.00,
    PRIMARY KEY (question_id),
    KEY idx_questions_exam (exam_id),
    CONSTRAINT fk_questions_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Exam attempts and answers (online exams)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_attempts (
    attempt_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    exam_id      BIGINT UNSIGNED NOT NULL,
    student_id   BIGINT UNSIGNED NOT NULL,
    started_at   DATETIME NULL DEFAULT NULL,
    submitted_at DATETIME NULL DEFAULT NULL,
    status       VARCHAR(20) NOT NULL DEFAULT 'IN_PROGRESS',
    score        DECIMAL(10, 2) NULL DEFAULT NULL,
    total_marks  DECIMAL(10, 2) NULL DEFAULT NULL,
    PRIMARY KEY (attempt_id),
    KEY idx_attempts_exam_student (exam_id, student_id),
    CONSTRAINT fk_attempts_exam
        FOREIGN KEY (exam_id) REFERENCES exams (exam_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attempts_student
        FOREIGN KEY (student_id) REFERENCES students (student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS answers (
    answer_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    attempt_id  BIGINT UNSIGNED NOT NULL,
    question_id BIGINT UNSIGNED NOT NULL,
    answer_text VARCHAR(500) NOT NULL,
    PRIMARY KEY (answer_id),
    UNIQUE KEY uq_answers_attempt_question (attempt_id, question_id),
    CONSTRAINT fk_answers_attempt
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts (attempt_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_answers_question
        FOREIGN KEY (question_id) REFERENCES questions (question_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Password-reset OTPs (email flow; 5-minute expiry enforced in code)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_otps (
    otp_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id      BIGINT UNSIGNED NOT NULL,
    otp_hash     VARCHAR(255) NOT NULL,
    expires_at   DATETIME NOT NULL,
    attempts     INT NOT NULL DEFAULT 0,
    is_verified  TINYINT(1) NOT NULL DEFAULT 0,
    is_used      TINYINT(1) NOT NULL DEFAULT 0,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (otp_id),
    KEY idx_otps_user (user_id),
    CONSTRAINT fk_otps_user
        FOREIGN KEY (user_id) REFERENCES users (user_id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Online exam camera flags (matches backend/exam_attempts.py)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proctoring_events (
    event_id       BIGINT AUTO_INCREMENT PRIMARY KEY,
    attempt_id     INT NOT NULL,
    exam_id        INT NOT NULL,
    student_id     INT NOT NULL,
    event_type     VARCHAR(40) NOT NULL,
    detail         VARCHAR(255) NULL,
    warning_number INT NOT NULL DEFAULT 0,
    created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_proctoring_exam (exam_id),
    INDEX idx_proctoring_attempt (attempt_id)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- Face ID normalized 48-float landmark vectors (matches backend/face_id.py)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS student_face_profiles (
    face_id         INT AUTO_INCREMENT PRIMARY KEY,
    student_id      INT NOT NULL UNIQUE,
    descriptor_json TEXT NOT NULL,
    sample_count    INT NOT NULL DEFAULT 1,
    enrolled_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_face_student (student_id)
) ENGINE = InnoDB;
