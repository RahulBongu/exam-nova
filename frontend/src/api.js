export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

const TOKEN_STORAGE_KEY = "examnova_token";

async function fetchData(endpoint, options = {}) {
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);

  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { "X-ExamNova-Token": token } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const responseText = await response.text();
  let data = null;

  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = responseText;
    }
  }

  if (!response.ok) {
    const message =
      (data && typeof data === "object" && (data.detail || data.message)) ||
      (typeof data === "string" && data) ||
      `Request failed with status ${response.status}`;

    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return data;
}

const get = (endpoint) => fetchData(endpoint);

const post = (endpoint, body) =>
  fetchData(endpoint, {
    method: "POST",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const put = (endpoint, body) =>
  fetchData(endpoint, {
    method: "PUT",
    body: JSON.stringify(body),
  });

const del = (endpoint) =>
  fetchData(endpoint, { method: "DELETE" });

// --------------------------------------------------
// AUTHENTICATION & PASSWORD RESET
// --------------------------------------------------

export const loginUser = (credentials) => post("/auth/login", credentials);
export const getCurrentUser = () => get("/auth/me");

export const changePassword = async (currentPassword, newPassword) => {
  const data = await post("/auth/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
  });

  if (!data || !data.access_token) {
    throw new Error(
      "Password changed, but the server did not return a replacement token. Please log in again."
    );
  }

  sessionStorage.setItem(TOKEN_STORAGE_KEY, data.access_token);
  return data;
};

export const requestPasswordResetOtp = (email) =>
  post("/password-reset/request-otp", { email });

export const verifyPasswordResetOtp = (email, otp) =>
  post("/password-reset/verify-otp", { email, otp });

export const confirmPasswordReset = (email, otp, newPassword) =>
  post("/password-reset/reset-password", {
    email,
    otp,
    new_password: newPassword,
  });

// --------------------------------------------------
// STUDENTS
// --------------------------------------------------

export const getStudents = () => get("/students/");
export const createStudent = (studentData) => post("/students/", studentData);
export const updateStudent = (studentId, studentData) =>
  put(`/students/${Number(studentId)}`, studentData);
export const deleteStudent = (studentId) =>
  del(`/students/${Number(studentId)}`);
export const getMyProfile = () => get("/students/me");

// --------------------------------------------------
// EXAMS
// --------------------------------------------------

export const getExams = () => get("/exams/");
export const createExam = (examData) => post("/exams/", examData);
export const updateExam = (examId, examData) =>
  put(`/exams/${Number(examId)}`, examData);
export const deleteExam = (examId) => del(`/exams/${Number(examId)}`);

// --------------------------------------------------
// ROOMS
// --------------------------------------------------

export const getRooms = () => get("/rooms/");
export const createRoom = (roomData) => post("/rooms/", roomData);
export const updateRoom = (roomId, roomData) =>
  put(`/rooms/${Number(roomId)}`, roomData);
export const deleteRoom = (roomId) => del(`/rooms/${Number(roomId)}`);

// --------------------------------------------------
// REGISTRATIONS
// --------------------------------------------------

export const getRegistrations = (examId = null) =>
  get(`/registrations/${examId ? `?exam_id=${Number(examId)}` : ""}`);
export const createRegistration = (registrationData) =>
  post("/registrations/", registrationData);
export const bulkCreateRegistrations = (examId, studentIds) =>
  post("/registrations/bulk", {
    exam_id: Number(examId),
    student_ids: studentIds.map(Number),
  });
export const deleteRegistration = (registrationId) =>
  del(`/registrations/${Number(registrationId)}`);
export const getMyRegistrations = () => get("/registrations/student/me");

// --------------------------------------------------
// SEATING
// --------------------------------------------------

export const getSeatingAssignments = (examId = null) =>
  get(`/seating/${examId ? `?exam_id=${Number(examId)}` : ""}`);
export const generateSeating = (examId) =>
  post(`/seating/generate/${Number(examId)}`);
export const clearExamSeating = (examId) =>
  del(`/seating/exam/${Number(examId)}`);
export const getMySeatingAssignments = () => get("/seating/student/me");

// --------------------------------------------------
// ADMIN MANAGEMENT
// --------------------------------------------------

export const getAdmins = () => get("/admins/");
export const createAdmin = (adminData) => post("/admins/", adminData);
export const resetAdminPassword = (adminId) =>
  post(`/admins/${Number(adminId)}/reset-password`);
export const resetStudentPassword = (studentId) =>
  post(`/admins/students/${Number(studentId)}/reset-password`);

// --------------------------------------------------
// QR CODES & VERIFICATION
// --------------------------------------------------

export const getQrStatus = (examId) => get(`/qr/${Number(examId)}`);
export const generateQrCodes = (examId) =>
  post(`/qr/generate/${Number(examId)}`);
export const verifyQrToken = (token) => post("/qr/verify", { token });

// --------------------------------------------------
// ATTENDANCE
// --------------------------------------------------

export const getAttendance = (examId = "") =>
  get(`/attendance/${examId ? `?exam_id=${Number(examId)}` : ""}`);
export const getStudentAttendanceHistory = (studentId) =>
  get(`/attendance/student/${Number(studentId)}`);
export const markManualAttendance = (attendanceData) =>
  post("/attendance/manual", attendanceData);
export const correctAttendance = (attendanceId, attendanceStatus) =>
  put(`/attendance/manual/${Number(attendanceId)}`, {
    attendance_status: attendanceStatus,
  });

// --------------------------------------------------
// QUESTIONS (QUESTION BANK)
// --------------------------------------------------

export const getExamQuestions = (examId) =>
  get(`/questions/exam/${Number(examId)}`);
export const createQuestion = (questionData) =>
  post("/questions/", questionData);
export const bulkCreateQuestions = (examId, questions) =>
  post("/questions/bulk", { exam_id: Number(examId), questions });
export const updateQuestion = (questionId, questionData) =>
  put(`/questions/${Number(questionId)}`, questionData);
export const deleteQuestion = (questionId) =>
  del(`/questions/${Number(questionId)}`);
export const getStudentExamQuestions = (examId) =>
  get(`/questions/student/exam/${Number(examId)}`);

// --------------------------------------------------
// ONLINE EXAM ATTEMPTS & RESULTS
// --------------------------------------------------

export const startExamAttempt = (examId) =>
  post("/attempts/start", { exam_id: Number(examId) });
export const getStudentExamAttempt = (attemptId) =>
  get(`/attempts/${Number(attemptId)}`);
export const saveExamAnswer = (attemptId, questionId, selectedOption) =>
  put(`/attempts/${Number(attemptId)}/answers/${Number(questionId)}`, {
    selected_option: selectedOption,
  });
export const clearExamAnswer = (attemptId, questionId) =>
  del(`/attempts/${Number(attemptId)}/answers/${Number(questionId)}`);
export const submitExamAttempt = (attemptId) =>
  post(`/attempts/${Number(attemptId)}/submit`);

export const getExamResults = (examId) =>
  get(`/attempts/results/${Number(examId)}`);
export const updateResultPublication = (examId, published) =>
  put(`/attempts/results/${Number(examId)}/publication`, {
    published: Boolean(published),
  });
export const getStudentExamResult = (examId) =>
  get(`/attempts/results/student/${Number(examId)}`);

// --------------------------------------------------
// PERFORMANCE ANALYTICS
// --------------------------------------------------

export const getAnalyticsOverview = (passingPercentage = 40) =>
  get(
    `/analytics/overview?passing_percentage=${encodeURIComponent(
      Number(passingPercentage)
    )}`
  );
export const getExamPerformance = (examId, passingPercentage = 40) =>
  get(
    `/analytics/exams/${Number(examId)}?passing_percentage=${encodeURIComponent(
      Number(passingPercentage)
    )}`
  );
export const getStudentPerformance = (studentId) =>
  get(`/analytics/students/${Number(studentId)}`);
