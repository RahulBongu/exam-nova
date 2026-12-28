// ExamNova frontend API client.
// All endpoints map to the FastAPI backend (see backend/main.py).

import { API_BASE_URL, TOKEN_KEY } from "./config";

// Track slow requests (>3s) so the UI can calmly report cold starts.
let slowRequestListeners = new Set();
let pendingRequests = 0;
let slowTimerId = null;
let isSlowServer = false;

function notifySlowListeners(value) {
  if (isSlowServer === value) return;
  isSlowServer = value;
  slowRequestListeners.forEach((fn) => fn(value));
}

export function subscribeSlowServer(listener) {
  slowRequestListeners.add(listener);
  listener(isSlowServer);
  return () => {
    slowRequestListeners.delete(listener);
  };
}

function beginTrackedRequest() {
  pendingRequests += 1;
  if (pendingRequests === 1 && !slowTimerId) {
    slowTimerId = window.setTimeout(() => {
      slowTimerId = null;
      if (pendingRequests > 0) notifySlowListeners(true);
    }, 3000);
  }
}

function endTrackedRequest() {
  pendingRequests = Math.max(0, pendingRequests - 1);
  if (pendingRequests === 0) {
    if (slowTimerId) {
      window.clearTimeout(slowTimerId);
      slowTimerId = null;
    }
    notifySlowListeners(false);
  }
}

async function fetchData(endpoint, options = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY);

  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { "X-ExamNova-Token": token } : {}),
    ...(options.headers || {}),
  };

  beginTrackedRequest();
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });
  } finally {
    endTrackedRequest();
  }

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

export const healthCheck = () =>
  fetch(`${API_BASE_URL}/health`, { method: "GET" }).catch(() => null);

export const getDashboardSummary = () => get("/dashboard/summary");

export const getDashboardInsights = (passingPercentage = 40) =>
  get(`/dashboard/insights?passing_percentage=${encodeURIComponent(passingPercentage)}`);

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
// AUTHENTICATION
// --------------------------------------------------

export const loginUser = (credentials) =>
  post("/auth/login", credentials);

export const getCurrentUser = () =>
  get("/auth/me");

// Stores the replacement authentication token after password change.
export const changePassword = async (currentPassword, newPassword) => {
  const data = await post("/auth/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
  });

  if (!data || !data.access_token) {
    throw new Error(
      "Password changed, but the server did not return a replacement authentication token. Please log in again."
    );
  }

  sessionStorage.setItem(TOKEN_KEY, data.access_token);

  return data;
};


// --------------------------------------------------
// PASSWORD RESET (email OTP flow)
// --------------------------------------------------

export const requestPasswordOtp = (email) =>
  post("/password-reset/request-otp", { email });

export const verifyPasswordOtp = (email, otp) =>
  post("/password-reset/verify-otp", { email, otp });

export const resetPassword = (email, otp, newPassword) =>
  post("/password-reset/reset-password", {
    email,
    otp,
    new_password: newPassword,
  });


// --------------------------------------------------
// DASHBOARD AND ADMINISTRATION
// --------------------------------------------------

export const getStudents = () => get("/students/");
export const getExams = () => get("/exams/");
export const getRooms = () => get("/rooms/");
export const getRegistrations = () => get("/registrations/");

export const getSeatingAssignments = (examId) =>
  get(examId ? `/seating/?exam_id=${Number(examId)}` : "/seating/");

export const generateSeating = (examId) =>
  post(`/seating/generate/${Number(examId)}`);

export const createStudent = (studentData) =>
  post("/students/", studentData);

export const updateStudent = (studentId, studentData) =>
  put(`/students/${Number(studentId)}`, studentData);

export const deleteStudent = (studentId) =>
  del(`/students/${Number(studentId)}`);

export const createExam = (examData) =>
  post("/exams/", examData);

export const updateExam = (examId, examData) =>
  put(`/exams/${Number(examId)}`, examData);

export const deleteExam = (examId) =>
  del(`/exams/${Number(examId)}`);

export const createRoom = (roomData) =>
  post("/rooms/", roomData);

export const updateRoom = (roomId, roomData) =>
  put(`/rooms/${Number(roomId)}`, roomData);

export const deleteRoom = (roomId) =>
  del(`/rooms/${Number(roomId)}`);

export const createRegistration = (registrationData) =>
  post("/registrations/", registrationData);

export const deleteRegistration = (registrationId) =>
  del(`/registrations/${Number(registrationId)}`);


// --------------------------------------------------
// ADMIN MANAGEMENT
// --------------------------------------------------

export const getAdmins = () =>
  get("/admins/");

export const createAdmin = (adminData) =>
  post("/admins/", adminData);

// Reset ADMIN or STUDENT password using users.user_id.
export const resetAdminPassword = (adminId) =>
  post(`/admins/${Number(adminId)}/reset-password`);

// Reset STUDENT password using students.student_id.
export const resetStudentPassword = (studentId) =>
  post(`/admins/students/${Number(studentId)}/reset-password`);


// --------------------------------------------------
// QR CODE GENERATION AND VERIFICATION
// --------------------------------------------------

export const generateQrCodes = (examId) =>
  post(`/qr/generate/${Number(examId)}`);

export const verifyQrToken = (token, examId = null) => {
  const payload = { token };
  if (examId !== null && examId !== undefined && examId !== "") {
    payload.exam_id = Number(examId);
  }
  return post("/qr/verify", payload);
};

export const getQrCodes = (examId) =>
  get(`/qr/${Number(examId)}`);

// --------------------------------------------------
// FACE ID ENROLLMENT AND VERIFICATION (ADMIN ONLY)
// --------------------------------------------------

export const getFaceProfiles = () => get("/face-id/");

export const enrollStudentFace = (studentId, descriptor, sampleCount = 1) =>
  post(`/face-id/enroll/${Number(studentId)}`, {
    descriptor,
    sample_count: sampleCount,
  });

export const deleteStudentFace = (studentId) =>
  del(`/face-id/${Number(studentId)}`);

export const verifyFaceDescriptor = (descriptor, threshold) =>
  post("/face-id/verify", {
    descriptor,
    ...(threshold !== undefined ? { threshold } : {}),
  });

// Downloads a ZIP of freshly generated QR PNGs (tokens rotate on download).
export const downloadQrZip = async (examId) => {
  const token = sessionStorage.getItem(TOKEN_KEY);

  const response = await fetch(
    `${API_BASE_URL}/qr/download/${Number(examId)}`,
    {
      headers: token ? { "X-ExamNova-Token": token } : {},
    }
  );

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const data = await response.json();
      message = data.detail || data.message || message;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  return response.blob();
};


// --------------------------------------------------
// ATTENDANCE
// --------------------------------------------------

export const getAttendance = (examId = "") =>
  get(`/attendance/${examId ? `?exam_id=${Number(examId)}` : ""}`);

// Accepts either markManualAttendance(examId, studentId) or an object
// { exam_id, student_id }.
export const markManualAttendance = (examIdOrData, maybeStudentId) => {
  const data =
    examIdOrData !== null &&
    typeof examIdOrData === "object"
      ? examIdOrData
      : { exam_id: Number(examIdOrData), student_id: Number(maybeStudentId) };

  return post("/attendance/manual", data);
};

export const correctAttendance = (attendanceId, attendanceStatus) =>
  put(`/attendance/manual/${Number(attendanceId)}`, {
    attendance_status: attendanceStatus,
  });


// --------------------------------------------------
// ONLINE EXAMINATION RESULTS AND PUBLICATION
// --------------------------------------------------

export const getExamResults = (examId) =>
  get(`/attempts/results/${Number(examId)}`);

export const updateResultPublication = (examId, published) =>
  put(`/attempts/results/${Number(examId)}/publication`, {
    published: Boolean(published),
  });


// --------------------------------------------------
// STUDENT PROFILE AND REGISTRATIONS
// --------------------------------------------------

export const getMyProfile = () =>
  get("/students/me");

export const getMyRegistrations = () =>
  get("/registrations/student/me");

export const getMyAttendance = () =>
  get("/attendance/student/me");

export const getMyPublishedResults = () =>
  get("/attempts/student/me/results");

export const getMyExamHistory = () =>
  get("/attempts/student/me/history");


// --------------------------------------------------
// ONLINE EXAMINATION
// --------------------------------------------------

// Get questions available to the logged-in student
export const getStudentExamQuestions = (examId) =>
  get(`/questions/student/exam/${Number(examId)}`);

// Start an examination attempt
export const startExamAttempt = (examId) =>
  post("/attempts/start", {
    exam_id: Number(examId),
  });

// Get existing examination attempt
export const getStudentExamAttempt = (attemptId) =>
  get(`/attempts/${Number(attemptId)}`);

// Save an answer to a particular question
export const saveExamAnswer = (
  attemptId,
  questionId,
  selectedOption
) => {
  // Also support the previous object-style argument.
  const answer =
    typeof questionId === "object" && questionId !== null
      ? questionId
      : { selected_option: selectedOption };

  const actualQuestionId =
    typeof questionId === "object" && questionId !== null
      ? questionId.question_id
      : questionId;

  return put(
    `/attempts/${Number(attemptId)}/answers/${Number(actualQuestionId)}`,
    {
      selected_option: answer.selected_option,
    }
  );
};

// Submit examination
export const submitExamAttempt = (attemptId) =>
  post(`/attempts/${Number(attemptId)}/submit`);

// Log a neutral camera/face check event during an active exam attempt
export const recordProctoringEvent = (attemptId, eventType, detail = "") =>
  post(`/attempts/${Number(attemptId)}/proctoring-event`, {
    event_type: eventType,
    detail: detail ? String(detail).slice(0, 255) : null,
  });

// Admin: view summarized camera/face check events for an exam
export const getExamProctoringEvents = (examId) =>
  get(`/attempts/proctoring/${Number(examId)}`);

// Get published result for the logged-in student
export const getStudentExamResult = (examId) =>
  get(`/attempts/results/student/${Number(examId)}`);


// --------------------------------------------------
// STUDENT PERFORMANCE ANALYTICS
// ADMINISTRATOR ENDPOINTS
// --------------------------------------------------

export const getAnalyticsOverview = (passingPercentage = 40) =>
  get(
    `/analytics/overview?passing_percentage=${encodeURIComponent(
      Number(passingPercentage)
    )}`
  );

export const getExamPerformance = (examId, passingPercentage = 40) =>
  get(
    `/analytics/exams/${Number(
      examId
    )}?passing_percentage=${encodeURIComponent(Number(passingPercentage))}`
  );

export const getStudentPerformance = (studentId) =>
  get(`/analytics/students/${Number(studentId)}`);

export const getExamStudentPerformance = (examId, passingPercentage = 40) =>
  get(
    `/analytics/exams/${Number(
      examId
    )}/students?passing_percentage=${encodeURIComponent(
      Number(passingPercentage)
    )}`
  );
