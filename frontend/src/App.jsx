import { Suspense, lazy, useEffect, useState } from "react";

import {
  getStudents,
  getExams,
  getRooms,
  getRegistrations,
  getAttendance,
  getSeatingAssignments,
  generateSeating,
  generateQrCodes,
  markManualAttendance,
  correctAttendance,
} from "./api";
import { getCurrentUser, logoutUser } from "./auth";
import { EMPTY_DATA, getList, getExamId, getExamMode } from "./lib/utils";
import { Icon } from "./components/icons";

import Login from "./Login";

// Pages are lazy-loaded so heavy libraries (PDF/QR) stay out of the
// initial bundle and only download when their page is opened.
const page = (importer, name) =>
  lazy(() => importer().then((module) => ({ default: module[name] })));

const DashboardPage = page(() => import("./pages/admin/DashboardPage"), "DashboardPage");
const StudentsPage = page(() => import("./pages/admin/StudentsPage"), "StudentsPage");
const AddStudentPage = page(() => import("./pages/admin/AddStudentPage"), "AddStudentPage");
const ExamsPage = page(() => import("./pages/admin/ExamsPage"), "ExamsPage");
const RoomsPage = page(() => import("./pages/admin/RoomsPage"), "RoomsPage");
const RegistrationsPage = page(
  () => import("./pages/admin/RegistrationsPage"),
  "RegistrationsPage"
);
const SeatingPage = page(() => import("./pages/admin/SeatingPage"), "SeatingPage");
const QrCodesPage = page(() => import("./pages/admin/QrCodesPage"), "QrCodesPage");
const QrVerificationPage = page(
  () => import("./pages/admin/QrVerificationPage"),
  "QrVerificationPage"
);
const AttendancePage = page(() => import("./pages/admin/AttendancePage"), "AttendancePage");
const OnlineExamPage = page(() => import("./pages/admin/OnlineExamPage"), "OnlineExamPage");
const OnlineResultsPage = page(
  () => import("./pages/admin/OnlineResultsPage"),
  "OnlineResultsPage"
);
const AnalyticsPage = page(() => import("./pages/admin/AnalyticsPage"), "AnalyticsPage");
const AdminManagementPage = page(
  () => import("./pages/admin/AdminManagementPage"),
  "AdminManagementPage"
);
const PasswordChangePage = page(
  () => import("./pages/admin/PasswordChangePage"),
  "PasswordChangePage"
);

const StudentProfilePage = page(
  () => import("./pages/student/StudentProfilePage"),
  "StudentProfilePage"
);
const StudentExaminationsPage = page(
  () => import("./pages/student/StudentExaminationsPage"),
  "StudentExaminationsPage"
);
const StudentOnlineExamPage = page(
  () => import("./pages/student/StudentOnlineExamPage"),
  "StudentOnlineExamPage"
);
const StudentResultsPage = page(
  () => import("./pages/student/StudentResultsPage"),
  "StudentResultsPage"
);

function PageLoading() {
  return (
    <div className="ledger-sheet" role="status" aria-label="Loading page">
      <div className="sheet-header">
        <h3>Loading register</h3>
        <span className="sheet-meta">Please wait</span>
      </div>
      <div className="skeleton-rows">
        <span className="skeleton-line" />
        <span className="skeleton-line short" />
        <span className="skeleton-line" />
      </div>
    </div>
  );
}

import "./App.css";

const ADMIN_NAVIGATION = [
  { label: "Dashboard", icon: "dashboard", group: "Register", path: "/" },
  { label: "Students", icon: "students", group: "Register", path: "/students" },
  { label: "Add Student", icon: "studentAdd", group: "Register", path: "/students/new" },
  { label: "Exams", icon: "exams", group: "Register", path: "/exams" },
  { label: "Rooms", icon: "rooms", group: "Register", path: "/rooms" },
  { label: "Registrations", icon: "registrations", group: "Register", path: "/registrations" },
  { label: "Seating Assignments", icon: "seating", group: "Hall & Attendance", path: "/seating" },
  { label: "QR Codes", icon: "qr", group: "Hall & Attendance", path: "/qr-codes" },
  { label: "QR Verification", icon: "scan", group: "Hall & Attendance", path: "/qr-verification" },
  { label: "Attendance", icon: "attendance", group: "Hall & Attendance", path: "/attendance" },
  { label: "Online Examination", icon: "online", group: "Online & Insights", path: "/online-exams" },
  { label: "Online Results", icon: "results", group: "Online & Insights", path: "/online-results" },
  { label: "Performance Analytics", icon: "analytics", group: "Online & Insights", path: "/analytics" },
  { label: "Admin Management", icon: "admin", group: "Administration", path: "/admins" },
];

const STUDENT_NAVIGATION = [
  { label: "My Examinations", icon: "exams", path: "/student/exams" },
  { label: "My Results", icon: "results", path: "/student/results" },
  { label: "My Profile", icon: "user", path: "/student/profile" },
];

function adminPageFromPath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const match = ADMIN_NAVIGATION.find((item) => item.path === clean);
  return match ? match.label : "Dashboard";
}

function adminPathForPage(label) {
  return ADMIN_NAVIGATION.find((item) => item.label === label)?.path || "/";
}

function studentRouteFromPath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/student/exams";
  if (clean === "/student/results") return { page: "My Results", examId: null };
  if (clean === "/student/profile") return { page: "My Profile", examId: null };
  const examMatch = clean.match(/^\/student\/exams\/(\d+)$/);
  if (examMatch) return { page: "Online Exam", examId: examMatch[1] };
  return { page: "My Examinations", examId: null };
}

function studentPathForPage(page, examId = null) {
  if (page === "My Results") return "/student/results";
  if (page === "My Profile") return "/student/profile";
  if (page === "Online Exam" && examId) return `/student/exams/${examId}`;
  return "/student/exams";
}

function isAdminRole(user) {
  return user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
}

function passwordChangeRequiredFor(user) {
  return user?.must_change_password === true || Number(user?.must_change_password) === 1;
}

function SidebarShell({ heading, navigation, activePage, onNavigate, footerLabel }) {
  const groups = [];
  navigation.forEach((item) => {
    const groupName = item.group || heading;
    let group = groups.find((entry) => entry.name === groupName);
    if (!group) {
      group = { name: groupName, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  });

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-logo">E</div>
        <div>
          <h2>ExamNova</h2>
          <p>{footerLabel}</p>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label={heading}>
        {groups.map((group, index) => (
          <div key={group.name}>
            {index > 0 && <div className="nav-group-divider" aria-hidden="true" />}
            <p className="menu-heading">{group.name}</p>
            {group.items.map((item) => (
              <button
                key={item.label}
                type="button"
                className={`nav-item ${activePage === item.label ? "active" : ""}`}
                onClick={() => onNavigate(item.label)}
                aria-current={activePage === item.label ? "page" : undefined}
              >
                <span className="nav-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <span>Examination Office</span>
        <strong>{new Date().getFullYear()}</strong>
      </div>
    </aside>
  );
}

function PageHeader({ breadcrumb, title, currentUser, onLogout, roleLabel }) {
  return (
    <header className="page-header">
      <div>
        <p className="breadcrumb">{breadcrumb}</p>
        <h1>{title}</h1>
      </div>

      <div className="admin-profile">
        <div className="admin-avatar" aria-hidden="true">
          {(currentUser?.username || "U").charAt(0).toUpperCase()}
        </div>
        <div className="admin-profile-text">
          <strong>{currentUser?.username || "User"}</strong>
          <p>{roleLabel || currentUser?.role}</p>
        </div>
        <button type="button" className="secondary-button small-button" onClick={onLogout}>
          <span className="button-icon">
            <Icon name="logout" size={16} />
          </span>
          Logout
        </button>
      </div>
    </header>
  );
}

export default function App() {
  const [activePage, setActivePage] = useState(() =>
    adminPageFromPath(window.location.pathname)
  );
  const [studentActivePage, setStudentActivePage] = useState(
    () => studentRouteFromPath(window.location.pathname).page
  );
  const [studentSelectedExam, setStudentSelectedExam] = useState(() => {
    const { examId } = studentRouteFromPath(window.location.pathname);
    return examId ? { exam_id: Number(examId) } : null;
  });
  const [dashboardData, setDashboardData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  const [selectedSeatingExamId, setSelectedSeatingExamId] = useState("");
  const [generatingSeating, setGeneratingSeating] = useState(false);
  const [seatingMessage, setSeatingMessage] = useState("");
  const [seatingError, setSeatingError] = useState("");

  const [selectedQrExamId, setSelectedQrExamId] = useState("");
  const [qrCodes, setQrCodes] = useState([]);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrMessage, setQrMessage] = useState("");
  const [qrError, setQrError] = useState("");

  const [markingAttendanceKey, setMarkingAttendanceKey] = useState(null);
  const [manualAttendanceMessage, setManualAttendanceMessage] = useState("");
  const [manualAttendanceError, setManualAttendanceError] = useState("");

  const [correctingAttendanceKey, setCorrectingAttendanceKey] = useState(null);
  const [attendanceCorrectionMessage, setAttendanceCorrectionMessage] = useState("");
  const [attendanceCorrectionError, setAttendanceCorrectionError] = useState("");

  function navigateAdmin(label, replace = false) {
    setActivePage(label);
    const nextPath = adminPathForPage(label);
    if (window.location.pathname !== nextPath) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", nextPath);
    }
  }

  function navigateStudent(label, examObj = null, replace = false) {
    setStudentActivePage(label);
    if (examObj) {
      setStudentSelectedExam(examObj);
    } else if (label !== "Online Exam") {
      setStudentSelectedExam(null);
    }
    const nextPath = studentPathForPage(label, examObj?.exam_id);
    if (window.location.pathname !== nextPath) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", nextPath);
    }
  }

  useEffect(() => {
    function handlePopState() {
      const path = window.location.pathname;
      if (currentUser?.role === "STUDENT") {
        const route = studentRouteFromPath(path);
        setStudentActivePage(route.page);
        if (route.examId) {
          setStudentSelectedExam((prev) =>
            prev && Number(prev.exam_id) === Number(route.examId)
              ? prev
              : { exam_id: Number(route.examId) }
          );
        } else {
          setStudentSelectedExam(null);
        }
      } else {
        setActivePage(adminPageFromPath(path));
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [currentUser?.role]);

  async function loadDashboard(preferredSeatingExamId) {
    try {
      setLoadError("");

      const [
        studentsResponse,
        examsResponse,
        roomsResponse,
        registrationsResponse,
        attendanceResponse,
      ] = await Promise.all([
        getStudents(),
        getExams(),
        getRooms(),
        getRegistrations(),
        getAttendance(),
      ]);

      const exams = getList(examsResponse, ["exams", "data"]);
      const rooms = getList(roomsResponse, ["rooms", "data"]);
      const offlineExams = exams.filter((exam) => getExamMode(exam) === "OFFLINE");

      const candidateId = preferredSeatingExamId || selectedSeatingExamId;
      const activeOfflineExam =
        offlineExams.find((exam) => String(getExamId(exam)) === String(candidateId)) ||
        offlineExams[0] ||
        null;

      let assignments = [];

      if (activeOfflineExam) {
        const activeOfflineId = String(getExamId(activeOfflineExam));
        setSelectedSeatingExamId(activeOfflineId);
        const seatingResponse = await getSeatingAssignments(Number(activeOfflineId));
        assignments = getList(seatingResponse, ["assignments", "seating", "data"]);
      } else {
        setSelectedSeatingExamId("");
      }

      setDashboardData({
        students: getList(studentsResponse, ["students", "data"]),
        exams,
        rooms,
        registrations: getList(registrationsResponse, ["registrations", "data"]),
        assignments,
        attendance: getList(attendanceResponse, ["attendance", "data"]),
      });

      if (exams.length > 0) {
        const onlineExam = exams.find((exam) => getExamMode(exam) === "ONLINE");

        setSelectedQrExamId(
          (previous) => previous || String(getExamId(onlineExam ?? exams[0]))
        );
      }
    } catch (error) {
      console.error("Dashboard loading error:", error);
      setLoadError(
        "Unable to load ExamNova data. Check that the backend and database are running."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectSeatingExam(nextExamId) {
    setSelectedSeatingExamId(nextExamId);
    setSeatingMessage("");
    setSeatingError("");
    if (!nextExamId) {
      setDashboardData((previous) => ({ ...previous, assignments: [] }));
      return;
    }
    try {
      const seatingResponse = await getSeatingAssignments(Number(nextExamId));
      const assignments = getList(seatingResponse, ["assignments", "seating", "data"]);
      setDashboardData((previous) => ({ ...previous, assignments }));
    } catch (error) {
      console.error("Seating load error:", error);
      setSeatingError(error.message ?? "Unable to load seating assignments.");
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function checkSession() {
      try {
        const user = await getCurrentUser();

        if (!cancelled && user) {
          setCurrentUser(user);

          if (!passwordChangeRequiredFor(user) && isAdminRole(user)) {
            await loadDashboard();
          } else {
            setLoading(false);
          }
        }
      } catch (error) {
        console.error("Session validation error:", error);
        if (!cancelled) {
          setSessionError(
            "Could not verify your session. Check that the server is running, then sign in again."
          );
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    }

    checkSession();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleLoginSuccess(user) {
    setCurrentUser(user);

    if (!passwordChangeRequiredFor(user) && isAdminRole(user)) {
      setLoading(true);
      setLoadError("");
      await loadDashboard();
    } else {
      setLoading(false);
    }
  }

  async function handlePasswordChanged() {
    setCurrentUser((previous) => ({
      ...previous,
      must_change_password: false,
    }));

    if (isAdminRole(currentUser)) {
      setLoading(true);
      setLoadError("");
      await loadDashboard();
    } else {
      setLoading(false);
    }
  }

  function handleLogout() {
    logoutUser();
    setCurrentUser(null);
    setDashboardData(EMPTY_DATA);
    setSelectedSeatingExamId("");
    setActivePage("Dashboard");
    setStudentActivePage("My Examinations");
    setStudentSelectedExam(null);
    setLoadError("");
    setLoading(true);
    if (window.location.pathname !== "/") {
      window.history.replaceState({}, "", "/");
    }
  }

  async function handleGenerateSeating() {
    const offlineExams = dashboardData.exams.filter(
      (exam) => getExamMode(exam) === "OFFLINE"
    );
    const offlineExam =
      offlineExams.find(
        (exam) => String(getExamId(exam)) === String(selectedSeatingExamId)
      ) || offlineExams[0];

    if (!offlineExam) {
      setSeatingError("No offline examination is available for seating generation.");
      return;
    }

    const examId = Number(getExamId(offlineExam));

    try {
      setGeneratingSeating(true);
      setSeatingMessage("");
      setSeatingError("");

      const result = await generateSeating(examId);

      const seatingResponse = await getSeatingAssignments(examId);

      const assignments = getList(seatingResponse, ["assignments", "seating", "data"]);

      setSelectedSeatingExamId(String(examId));
      setDashboardData((previous) => ({
        ...previous,
        assignments,
      }));

      setSeatingMessage(result.message ?? "Seating generation completed successfully.");
    } catch (error) {
      console.error("Seating generation error:", error);
      setSeatingError(error.message ?? "Unable to generate seating assignments.");
    } finally {
      setGeneratingSeating(false);
    }
  }

  async function handleGenerateQrCodes() {
    if (!selectedQrExamId) {
      setQrError("Please select an examination first.");
      return;
    }

    try {
      setGeneratingQr(true);
      setQrMessage("");
      setQrError("");
      setQrCodes([]);

      const result = await generateQrCodes(Number(selectedQrExamId));

      const generatedCodes = getList(result, ["qr_codes", "data"]);

      setQrCodes(generatedCodes);
      setQrMessage(
        result.message ??
          `${generatedCodes.length} QR codes generated successfully.`
      );

      if (generatedCodes.length === 0) {
        setQrMessage(
          result.message ??
            "No QR codes were returned. Check the exam registrations."
        );
      }
    } catch (error) {
      console.error("QR generation error:", error);
      setQrError(error.message ?? "Unable to generate QR codes.");
    } finally {
      setGeneratingQr(false);
    }
  }

  async function handleMarkManualAttendance(examId, studentId) {
    const key = `${examId}:${studentId}`;

    try {
      setMarkingAttendanceKey(key);
      setManualAttendanceMessage("");
      setManualAttendanceError("");

      const result = await markManualAttendance(examId, studentId);

      const attendanceResponse = await getAttendance();

      const updatedAttendance = getList(attendanceResponse, ["attendance", "data"]);

      setDashboardData((previous) => ({
        ...previous,
        attendance: updatedAttendance,
      }));

      setManualAttendanceMessage(
        result.message ?? "Manual attendance recorded successfully."
      );
    } catch (error) {
      console.error("Manual attendance error:", error);
      setManualAttendanceError(error.message ?? "Unable to mark manual attendance.");
    } finally {
      setMarkingAttendanceKey(null);
    }
  }

  async function handleCorrectAttendance(attendanceId, attendanceStatus, actionKey) {
    try {
      setCorrectingAttendanceKey(actionKey);
      setAttendanceCorrectionMessage("");
      setAttendanceCorrectionError("");

      const result = await correctAttendance(attendanceId, attendanceStatus);

      const attendanceResponse = await getAttendance();

      const updatedAttendance = getList(attendanceResponse, ["attendance", "data"]);

      setDashboardData((previous) => ({
        ...previous,
        attendance: updatedAttendance,
      }));

      setAttendanceCorrectionMessage(
        result.message ?? "Attendance status updated successfully."
      );
    } catch (error) {
      console.error("Attendance correction error:", error);
      setAttendanceCorrectionError(
        error.message ?? "Unable to update attendance status."
      );
    } finally {
      setCorrectingAttendanceKey(null);
    }
  }

  function renderPage() {
    switch (activePage) {
      case "Admin Management":
        if (currentUser?.role !== "SUPER_ADMIN") {
          return (
            <section className="page-placeholder">
              <span className="placeholder-icon">
                <Icon name="seal" size={30} />
              </span>
              <h2>Access restricted</h2>
              <p>Only SUPER_ADMIN users can access Admin Management.</p>
            </section>
          );
        }
        return <AdminManagementPage />;

      case "Students":
        return (
          <StudentsPage
            students={dashboardData.students}
            onStudentsChanged={loadDashboard}
          />
        );

      case "Add Student":
        return <AddStudentPage onStudentCreated={loadDashboard} />;

      case "Exams":
        return (
          <ExamsPage exams={dashboardData.exams} onExamCreated={loadDashboard} />
        );

      case "Rooms":
        return (
          <RoomsPage rooms={dashboardData.rooms} onRoomsChanged={loadDashboard} />
        );

      case "Registrations":
        return (
          <RegistrationsPage
            registrations={dashboardData.registrations}
            students={dashboardData.students}
            exams={dashboardData.exams}
            onRegistrationCreated={loadDashboard}
          />
        );

      case "Seating Assignments": {
        const offlineExams = dashboardData.exams.filter(
          (exam) => getExamMode(exam) === "OFFLINE"
        );
        const selectedOfflineExam =
          offlineExams.find(
            (exam) => String(getExamId(exam)) === String(selectedSeatingExamId)
          ) ||
          offlineExams[0] ||
          null;

        return (
          <>
            <div className="ledger-sheet">
              <div className="sheet-header">
                <div>
                  <h3>Seating Management</h3>
                  <span className="sheet-meta">
                    Generate and refresh seat assignments for any offline examination
                  </span>
                </div>
                <div className="toolbar-group">
                  <label htmlFor="seating-exam-select" className="sr-only">
                    Select offline examination
                  </label>
                  <select
                    id="seating-exam-select"
                    className="filter-select"
                    value={selectedSeatingExamId}
                    onChange={(event) => handleSelectSeatingExam(event.target.value)}
                    disabled={offlineExams.length === 0 || loading}
                  >
                    {offlineExams.length === 0 ? (
                      <option value="">No offline examinations</option>
                    ) : (
                      offlineExams.map((exam) => {
                        const id = String(getExamId(exam));
                        return (
                          <option key={id} value={id}>
                            {exam.exam_name || `Examination #${id}`} (#{id})
                          </option>
                        );
                      })
                    )}
                  </select>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={handleGenerateSeating}
                    disabled={generatingSeating || loading || !selectedOfflineExam}
                  >
                    {generatingSeating ? "Generating..." : "Generate Seating"}
                  </button>
                </div>
              </div>
              {(seatingMessage || seatingError) && (
                <div className="sheet-body">
                  {seatingMessage && (
                    <p role="status" className="success-message">
                      {seatingMessage}
                    </p>
                  )}
                  {seatingError && (
                    <p role="alert" className="error-message">
                      {seatingError}
                    </p>
                  )}
                </div>
              )}
            </div>

            <SeatingPage
              assignments={dashboardData.assignments}
              rooms={dashboardData.rooms}
              students={dashboardData.students}
              selectedExam={selectedOfflineExam}
            />
          </>
        );
      }

      case "QR Codes":
        return (
          <QrCodesPage
            exams={dashboardData.exams}
            students={dashboardData.students}
            selectedExamId={selectedQrExamId}
            setSelectedExamId={(value) => {
              setSelectedQrExamId(value);
              setQrCodes([]);
              setQrMessage("");
              setQrError("");
            }}
            qrCodes={qrCodes}
            generatingQr={generatingQr}
            qrMessage={qrMessage}
            qrError={qrError}
            onGenerate={handleGenerateQrCodes}
          />
        );

      case "QR Verification":
        return (
          <QrVerificationPage
            students={dashboardData.students}
            exams={dashboardData.exams}
          />
        );

      case "Attendance":
        return (
          <AttendancePage
            attendance={dashboardData.attendance}
            exams={dashboardData.exams}
            students={dashboardData.students}
            registrations={dashboardData.registrations}
            onMarkManualAttendance={handleMarkManualAttendance}
            onCorrectAttendance={handleCorrectAttendance}
            markingAttendanceKey={markingAttendanceKey}
            correctingAttendanceKey={correctingAttendanceKey}
            manualAttendanceMessage={manualAttendanceMessage}
            manualAttendanceError={manualAttendanceError}
            attendanceCorrectionMessage={attendanceCorrectionMessage}
            attendanceCorrectionError={attendanceCorrectionError}
          />
        );

      case "Online Examination":
        return (
          <OnlineExamPage
            exams={dashboardData.exams}
            students={dashboardData.students}
            registrations={dashboardData.registrations}
          />
        );

      case "Online Results":
        return (
          <OnlineResultsPage
            exams={dashboardData.exams}
            registrations={dashboardData.registrations}
          />
        );

      case "Performance Analytics":
        return (
          <AnalyticsPage exams={dashboardData.exams} students={dashboardData.students} />
        );

      default:
        return <DashboardPage data={dashboardData} onNavigate={navigateAdmin} />;
    }
  }

  if (authLoading) {
    return (
      <div className="login-page">
        <div className="auth-loading" role="status">
          <span className="brand-logo">E</span>
          <p>Checking your session</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        {sessionError && (
          <div className="session-banner" role="alert">
            {sessionError}
          </div>
        )}
        <Login onLoginSuccess={handleLoginSuccess} />
      </>
    );
  }

  if (passwordChangeRequiredFor(currentUser)) {
    return (
      <Suspense
        fallback={
          <div className="login-page">
            <div className="auth-loading" role="status">
              <span className="brand-logo">E</span>
              <p>Opening your account</p>
            </div>
          </div>
        }
      >
        <PasswordChangePage
          currentUser={currentUser}
          onPasswordChanged={handlePasswordChanged}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  if (currentUser.role === "STUDENT") {
    const studentTitle =
      studentActivePage === "My Examinations"
        ? "My Examinations"
        : studentActivePage === "Online Exam"
          ? "Online Examination"
          : studentActivePage === "My Results"
            ? "My Examination Results"
            : "My Profile";

    return (
      <div className="app-layout">
        <SidebarShell
          heading="Student menu"
          navigation={STUDENT_NAVIGATION}
          activePage={
            studentActivePage === "Online Exam" ? "My Examinations" : studentActivePage
          }
          onNavigate={(label) => navigateStudent(label)}
          footerLabel="Student Portal"
        />

        <main className="main-content">
          <PageHeader
            breadcrumb={`Student Portal / ${studentActivePage}`}
            title={studentTitle}
            currentUser={currentUser}
            onLogout={handleLogout}
            roleLabel="STUDENT"
          />

          <div className="page-content">
            <Suspense fallback={<PageLoading />}>
            {studentActivePage === "My Examinations" ? (
              <StudentExaminationsPage
                onStartExam={(registration) => {
                  navigateStudent("Online Exam", registration);
                }}
              />
            ) : studentActivePage === "Online Exam" && studentSelectedExam ? (
              <StudentOnlineExamPage
                exam={studentSelectedExam}
                onBack={() => navigateStudent("My Examinations")}
              />
            ) : studentActivePage === "My Profile" ? (
              <StudentProfilePage />
            ) : (
              <StudentResultsPage />
            )}
            </Suspense>
          </div>

          <footer className="app-footer">
            ExamNova · Examination Office Register
          </footer>
        </main>
      </div>
    );
  }

  const adminNavigation = ADMIN_NAVIGATION.filter(
    (item) => item.label !== "Admin Management" || currentUser?.role === "SUPER_ADMIN"
  );

  return (
    <div className="app-layout">
      <SidebarShell
        heading="Main menu"
        navigation={adminNavigation}
        activePage={activePage}
        onNavigate={(label) => navigateAdmin(label)}
        footerLabel="Examination Register"
      />

      <main className="main-content">
        <PageHeader
          breadcrumb={`Pages / ${activePage}`}
          title={activePage}
          currentUser={currentUser}
          onLogout={handleLogout}
        />

        {loading ? (
          <div className="ledger-sheet" role="status" aria-label="Loading register">
            <div className="sheet-header">
              <h3>Loading register</h3>
              <span className="sheet-meta">Please wait</span>
            </div>
            <div className="skeleton-rows">
              <span className="skeleton-line" />
              <span className="skeleton-line short" />
              <span className="skeleton-line" />
            </div>
          </div>
        ) : loadError ? (
          <div className="page-placeholder">
            <span className="placeholder-icon">
              <Icon name="seal" size={30} />
            </span>
            <h2>Register unavailable</h2>
            <p role="alert">{loadError}</p>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setLoading(true);
                loadDashboard();
              }}
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="page-content">
            <Suspense fallback={<PageLoading />}>{renderPage()}</Suspense>
          </div>
        )}

        <footer className="app-footer">
          ExamNova · Examination Office Register
        </footer>
      </main>
    </div>
  );
}
