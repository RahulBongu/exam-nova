import { useCallback, useEffect, useState } from "react";
import {
  Armchair,
  Buildings,
  CalendarBlank,
  ChartBar,
  CheckSquareOffset,
  ClipboardText,
  Exam,
  GraduationCap,
  List,
  QrCode,
  Question,
  Scan,
  ShieldCheck,
  SignOut,
  SquaresFour,
  Trophy,
  User,
  Users,
  X,
} from "@phosphor-icons/react";

import {
  getAttendance,
  getExams,
  getRegistrations,
  getRooms,
  getSeatingAssignments,
  getStudents,
} from "./api";
import { getCurrentUser, logoutUser } from "./auth";
import { Alert, Badge, SkeletonRows } from "./components/ui/UiKit";
import { getExamId, getExamMode, getList } from "./utils/format";

import LoginPage from "./pages/auth/LoginPage";
import PasswordChangePage from "./pages/auth/PasswordChangePage";

import AdminManagementPage from "./pages/admin/AdminManagementPage";
import AnalyticsPage from "./pages/admin/AnalyticsPage";
import AttendancePage from "./pages/admin/AttendancePage";
import DashboardPage from "./pages/admin/DashboardPage";
import ExamsPage from "./pages/admin/ExamsPage";
import OnlineResultsPage from "./pages/admin/OnlineResultsPage";
import QrCodesPage from "./pages/admin/QrCodesPage";
import QrVerificationPage from "./pages/admin/QrVerificationPage";
import QuestionBankPage from "./pages/admin/QuestionBankPage";
import RegistrationsPage from "./pages/admin/RegistrationsPage";
import RoomsPage from "./pages/admin/RoomsPage";
import SeatingPage from "./pages/admin/SeatingPage";
import StudentsPage from "./pages/admin/StudentsPage";

import StudentExaminationsPage from "./pages/student/StudentExaminationsPage";
import StudentOnlineExamPage from "./pages/student/StudentOnlineExamPage";
import StudentProfilePage from "./pages/student/StudentProfilePage";
import StudentResultsPage from "./pages/student/StudentResultsPage";

const EMPTY_DATA = {
  students: [],
  exams: [],
  rooms: [],
  registrations: [],
  assignments: [],
  attendance: [],
};

const ADMIN_NAV_GROUPS = [
  {
    group: "Overview",
    items: [{ label: "Dashboard", icon: SquaresFour }],
  },
  {
    group: "Academic Setup",
    items: [
      { label: "Students", icon: Users },
      { label: "Exams", icon: CalendarBlank },
      { label: "Rooms", icon: Buildings },
      { label: "Registrations", icon: ClipboardText },
    ],
  },
  {
    group: "Offline Operations",
    items: [
      { label: "Seating Assignments", icon: Armchair },
      { label: "QR Codes", icon: QrCode },
      { label: "QR Verification", icon: Scan },
      { label: "Attendance", icon: CheckSquareOffset },
    ],
  },
  {
    group: "Online Assessment",
    items: [
      { label: "Question Bank", icon: Question },
      { label: "Online Results", icon: Trophy },
      { label: "Performance Analytics", icon: ChartBar },
    ],
  },
  {
    group: "Administration",
    items: [{ label: "Admin Management", icon: ShieldCheck, superAdminOnly: true }],
  },
];

const STUDENT_NAV = [
  { label: "My Examinations", icon: Exam },
  { label: "My Results", icon: Trophy },
  { label: "My Profile", icon: User },
];

export default function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [activePage, setActivePage] = useState("Dashboard");
  const [studentActivePage, setStudentActivePage] = useState("My Examinations");
  const [studentSelectedExam, setStudentSelectedExam] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [dashboardData, setDashboardData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((text, type = "success") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      setLoadError("");
      const [studentsRes, examsRes, roomsRes, registrationsRes, attendanceRes] =
        await Promise.all([
          getStudents(),
          getExams(),
          getRooms(),
          getRegistrations(),
          getAttendance(),
        ]);

      const exams = getList(examsRes, ["exams", "data"]);
      const offlineExam = exams.find((e) => getExamMode(e) === "OFFLINE");
      let assignments = [];
      if (offlineExam) {
        const seatingRes = await getSeatingAssignments(Number(getExamId(offlineExam)));
        assignments = getList(seatingRes, ["assignments", "seating", "data"]);
      }

      setDashboardData({
        students: getList(studentsRes, ["students", "data"]),
        exams,
        rooms: getList(roomsRes, ["rooms", "data"]),
        registrations: getList(registrationsRes, ["registrations", "data"]),
        assignments,
        attendance: getList(attendanceRes, ["attendance", "data"]),
      });
    } catch (err) {
      setLoadError(
        err.message ||
          "Unable to load ExamNova data. Verify that the API server and database are running."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initSession() {
      try {
        const user = await getCurrentUser();
        if (!cancelled && user) {
          setCurrentUser(user);
          const mustChange =
            user.must_change_password === true ||
            Number(user.must_change_password) === 1;
          if (!mustChange && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
            await loadDashboard();
          } else {
            setLoading(false);
          }
        }
      } catch {
        // Ignore stale session errors
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    initSession();
    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  async function handleLoginSuccess(user) {
    setCurrentUser(user);
    const mustChange =
      user?.must_change_password === true ||
      Number(user?.must_change_password) === 1;
    if (!mustChange && (user?.role === "ADMIN" || user?.role === "SUPER_ADMIN")) {
      setLoading(true);
      await loadDashboard();
    } else {
      setLoading(false);
    }
  }

  async function handlePasswordChanged() {
    setCurrentUser((prev) => ({ ...prev, must_change_password: false }));
    if (currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN") {
      setLoading(true);
      await loadDashboard();
    } else {
      setLoading(false);
    }
  }

  function handleLogout() {
    logoutUser();
    setCurrentUser(null);
    setDashboardData(EMPTY_DATA);
    setActivePage("Dashboard");
    setStudentActivePage("My Examinations");
    setStudentSelectedExam(null);
    setLoadError("");
    setLoading(true);
  }

  if (authLoading) {
    return (
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "24px" }}>
        <div className="surface-card" style={{ width: "360px" }}>
          <SkeletonRows count={3} />
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const passwordChangeRequired =
    currentUser.must_change_password === true ||
    Number(currentUser.must_change_password) === 1;

  if (passwordChangeRequired) {
    return (
      <PasswordChangePage
        currentUser={currentUser}
        onPasswordChanged={handlePasswordChanged}
        onLogout={handleLogout}
      />
    );
  }

  // Dedicated zero-distraction Student Online Exam screen
  if (
    currentUser.role === "STUDENT" &&
    studentActivePage === "Online Exam" &&
    studentSelectedExam
  ) {
    return (
      <>
        <StudentOnlineExamPage
          exam={studentSelectedExam}
          currentUser={currentUser}
          onBack={() => {
            setStudentSelectedExam(null);
            setStudentActivePage("My Examinations");
          }}
        />
        <ToastViewport toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const isStudent = currentUser.role === "STUDENT";
  const currentBreadcrumb = isStudent ? studentActivePage : activePage;

  function renderAdminPage() {
    switch (activePage) {
      case "Students":
        return (
          <StudentsPage
            students={dashboardData.students}
            onRefresh={loadDashboard}
            onToast={pushToast}
          />
        );
      case "Exams":
        return (
          <ExamsPage
            exams={dashboardData.exams}
            onRefresh={loadDashboard}
            onToast={pushToast}
            onNavigate={setActivePage}
          />
        );
      case "Rooms":
        return (
          <RoomsPage
            rooms={dashboardData.rooms}
            onRefresh={loadDashboard}
            onToast={pushToast}
          />
        );
      case "Registrations":
        return (
          <RegistrationsPage
            registrations={dashboardData.registrations}
            students={dashboardData.students}
            exams={dashboardData.exams}
            onRefresh={loadDashboard}
            onToast={pushToast}
          />
        );
      case "Seating Assignments":
        return (
          <SeatingPage
            exams={dashboardData.exams}
            rooms={dashboardData.rooms}
            onToast={pushToast}
          />
        );
      case "QR Codes":
        return <QrCodesPage exams={dashboardData.exams} onToast={pushToast} />;
      case "QR Verification":
        return <QrVerificationPage onAttendanceVerified={loadDashboard} />;
      case "Attendance":
        return (
          <AttendancePage
            attendance={dashboardData.attendance}
            exams={dashboardData.exams}
            students={dashboardData.students}
            registrations={dashboardData.registrations}
            onRefresh={loadDashboard}
            onToast={pushToast}
          />
        );
      case "Question Bank":
        return (
          <QuestionBankPage
            exams={dashboardData.exams}
            onRefresh={loadDashboard}
            onToast={pushToast}
          />
        );
      case "Online Results":
        return <OnlineResultsPage exams={dashboardData.exams} onToast={pushToast} />;
      case "Performance Analytics":
        return (
          <AnalyticsPage
            exams={dashboardData.exams}
            students={dashboardData.students}
          />
        );
      case "Admin Management":
        if (currentUser.role !== "SUPER_ADMIN") {
          return (
            <div className="surface-card">
              <Alert tone="danger">Only SUPER_ADMIN accounts can access Admin Management.</Alert>
            </div>
          );
        }
        return <AdminManagementPage onToast={pushToast} />;
      default:
        return <DashboardPage data={dashboardData} onNavigate={setActivePage} />;
    }
  }

  return (
    <div className="app-shell">
      <div
        className={`rail-backdrop ${mobileNavOpen ? "open" : ""}`}
        onClick={() => setMobileNavOpen(false)}
      />

      <aside className={`sidebar-rail ${mobileNavOpen ? "open" : ""}`}>
        <div className="rail-brand">
          <div className="rail-logo">
            <GraduationCap size={20} weight="bold" />
          </div>
          <div className="rail-brand-text">
            <h2>ExamNova</h2>
            <p>{isStudent ? "Student Portal" : "Academic Examination Suite"}</p>
          </div>
        </div>

        <nav className="rail-nav" aria-label="Main Navigation">
          {isStudent ? (
            <div>
              <p className="rail-group-label">Student Portal</p>
              <div className="rail-group-list">
                {STUDENT_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className={`rail-item ${
                        studentActivePage === item.label ? "active" : ""
                      }`}
                      onClick={() => {
                        setStudentActivePage(item.label);
                        setMobileNavOpen(false);
                      }}
                    >
                      <Icon size={17} weight={studentActivePage === item.label ? "fill" : "regular"} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            ADMIN_NAV_GROUPS.map((section) => {
              const visibleItems = section.items.filter(
                (item) => !item.superAdminOnly || currentUser.role === "SUPER_ADMIN"
              );
              if (visibleItems.length === 0) return null;

              return (
                <div key={section.group}>
                  <p className="rail-group-label">{section.group}</p>
                  <div className="rail-group-list">
                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activePage === item.label;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          className={`rail-item ${isActive ? "active" : ""}`}
                          onClick={() => {
                            setActivePage(item.label);
                            setMobileNavOpen(false);
                          }}
                        >
                          <Icon size={17} weight={isActive ? "fill" : "regular"} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </nav>

        <div className="rail-footer">
          <span className="rail-status">
            <span className="status-dot" />
            ExamNova API
          </span>
          <span className="mono">v1.1</span>
        </div>
      </aside>

      <div className="main-workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label="Toggle menu"
            >
              <List size={20} />
            </button>
            <div className="breadcrumb-trail">
              <span>{isStudent ? "Student Portal" : "Operations"}</span>
              <span>/</span>
              <strong>{currentBreadcrumb}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="user-pill">
              <div className="user-avatar">
                {(currentUser.username || "U").charAt(0).toUpperCase()}
              </div>
              <div className="user-meta">
                <strong>{currentUser.username}</strong>
                <Badge tone="accent">{currentUser.role}</Badge>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLogout}
            >
              <SignOut size={15} /> Sign Out
            </button>
          </div>
        </header>

        <main className="workspace-body">
          {isStudent ? (
            studentActivePage === "My Examinations" ? (
              <StudentExaminationsPage
                onStartExam={(exam) => {
                  setStudentSelectedExam(exam);
                  setStudentActivePage("Online Exam");
                }}
              />
            ) : studentActivePage === "My Results" ? (
              <StudentResultsPage currentUser={currentUser} />
            ) : (
              <StudentProfilePage onToast={pushToast} />
            )
          ) : loading ? (
            <div className="surface-card">
              <SkeletonRows count={6} />
            </div>
          ) : loadError ? (
            <div className="surface-card">
              <Alert tone="danger">{loadError}</Alert>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setLoading(true);
                  loadDashboard();
                }}
              >
                Retry Connection
              </button>
            </div>
          ) : (
            renderAdminPage()
          )}
        </main>

        <footer className="workspace-footer">
          <span>ExamNova — Offline & Online Examination Management System</span>
          <span className="mono">Institutional Portal</span>
        </footer>
      </div>

      <ToastViewport
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

function ToastViewport({ toasts, onDismiss }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast-item ${toast.type}`}>
          <span>{toast.text}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ color: "#cbd5e1", padding: "2px" }}
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
