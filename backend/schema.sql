-- ExamNova MySQL 8.0 Schema
CREATE DATABASE IF NOT EXISTS examnova
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE examnova;

CREATE TABLE IF NOT EXISTS students (
  student_id INT AUTO_INCREMENT PRIMARY KEY,
  register_number VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('SUPER_ADMIN', 'ADMIN', 'STUDENT') NOT NULL,
  student_id INT NULL UNIQUE,
  full_name VARCHAR(100) NULL,
  email VARCHAR(150) NULL UNIQUE,
  must_change_password TINYINT(1) NOT NULL DEFAULT 1,
  temporary_password_expires_at DATETIME NULL,
  token_version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS exams (
  exam_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_name VARCHAR(150) NOT NULL,
  subject VARCHAR(100) NOT NULL,
  exam_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  mode ENUM('OFFLINE', 'ONLINE') NOT NULL,
  results_published TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
  room_id INT AUTO_INCREMENT PRIMARY KEY,
  room_name VARCHAR(100) NOT NULL UNIQUE,
  capacity INT NOT NULL
);

CREATE TABLE IF NOT EXISTS seats (
  seat_id INT AUTO_INCREMENT PRIMARY KEY,
  room_id INT NOT NULL,
  seat_number VARCHAR(20) NOT NULL,
  UNIQUE KEY uq_room_seat (room_id, seat_number),
  CONSTRAINT fk_seats_room
    FOREIGN KEY (room_id) REFERENCES rooms(room_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS exam_registrations (
  registration_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  registered_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_student_reg (exam_id, student_id),
  CONSTRAINT fk_reg_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_reg_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS seating_assignments (
  assignment_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  room_id INT NOT NULL,
  seat_id INT NOT NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_student_seat (exam_id, student_id),
  UNIQUE KEY uq_exam_seat (exam_id, seat_id),
  CONSTRAINT fk_seat_assign_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_seat_assign_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_seat_assign_room
    FOREIGN KEY (room_id) REFERENCES rooms(room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_seat_assign_seat
    FOREIGN KEY (seat_id) REFERENCES seats(seat_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS qr_credentials (
  qr_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  expires_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_qr_exam_student (exam_id, student_id),
  CONSTRAINT fk_qr_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_qr_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS attendance (
  attendance_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  checked_in_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  verification_method ENUM('QR', 'MANUAL') NOT NULL DEFAULT 'MANUAL',
  attendance_status ENUM('PRESENT', 'ABSENT') NOT NULL DEFAULT 'PRESENT',
  UNIQUE KEY uq_att_exam_student (exam_id, student_id),
  CONSTRAINT fk_att_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_att_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
  question_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  question_text TEXT NOT NULL,
  option_a VARCHAR(500) NOT NULL,
  option_b VARCHAR(500) NOT NULL,
  option_c VARCHAR(500) NOT NULL,
  option_d VARCHAR(500) NOT NULL,
  correct_option ENUM('A', 'B', 'C', 'D') NOT NULL,
  marks DECIMAL(6, 2) NOT NULL DEFAULT 1.00,
  CONSTRAINT fk_questions_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  attempt_id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at DATETIME NULL,
  score DECIMAL(8, 2) NULL,
  total_marks DECIMAL(8, 2) NULL,
  status ENUM('IN_PROGRESS', 'SUBMITTED') NOT NULL DEFAULT 'IN_PROGRESS',
  CONSTRAINT fk_attempts_exam
    FOREIGN KEY (exam_id) REFERENCES exams(exam_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_attempts_student
    FOREIGN KEY (student_id) REFERENCES students(student_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS answers (
  answer_id INT AUTO_INCREMENT PRIMARY KEY,
  attempt_id INT NOT NULL,
  question_id INT NOT NULL,
  answer_text VARCHAR(500) NOT NULL,
  UNIQUE KEY uq_attempt_question (attempt_id, question_id),
  CONSTRAINT fk_answers_attempt
    FOREIGN KEY (attempt_id) REFERENCES exam_attempts(attempt_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_answers_question
    FOREIGN KEY (question_id) REFERENCES questions(question_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_reset_otps (
  otp_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_used TINYINT(1) NOT NULL DEFAULT 0,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_otp_user
    FOREIGN KEY (user_id) REFERENCES users(user_id)
    ON DELETE CASCADE
);
