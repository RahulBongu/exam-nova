import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";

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
  getMyRegistrations,
} from "./api";
import { getCurrentUser, logoutUser } from "./auth";
import { queryKeys } from "./lib/queryClient";
import { getList, getExamId, getExamMode } from "./lib/utils";
import { ExamNovaLogo } from "./components/ExamNovaLogo";
import { Icon } from "./components/icons";
import {
  CommandPalette,
  DelayedSkeleton,
  Drawer,
  InlineAlert,
  ThemeToggle,
  useToast,
} from "./components/ui";
import { StatusBanners } from "./components/StatusBanners";
import { LoginIntro } from "./components/LoginIntro";
import { NotFoundPage } from "./pages/NotFoundPage";
import Login from "./Login";

// Lazy page importers so we can prefetch on hover/focus and keep initial JS small.
const importers = {
  dashboard: () => import("./pages/admin/DashboardPage"),
  students: () => import("./pages/admin/StudentsPage"),
  exams: () => import("./pages/admin/ExamsPage"),
  rooms: () => import("./pages/admin/RoomsPage"),
  registrations: () => import("./pages/admin/RegistrationsPage"),
  seating: () => import("./pages/admin/SeatingPage"),
  qrCodes: () => import("./pages/admin/QrCodesPage"),
  qrVerification: () => import("./pages/admin/QrVerificationPage"),
  faceId: () => import("./pages/admin/FaceIdPage"),
  attendance: () => import("./pages/admin/AttendancePage"),
  onlineExam: () => import("./pages/admin/OnlineExamPage"),
  onlineResults: () => import("./pages/admin/OnlineResultsPage"),
  analytics: () => import("./pages/admin/AnalyticsPage"),
  admins: () => import("./pages/admin/AdminManagementPage"),
  passwordChange: () => import("./pages/admin/PasswordChangePage"),
  studentExams: () => import("./pages/student/StudentExaminationsPage"),
  studentExamRun: () => import("./pages/student/StudentOnlineExamPage"),
  studentDashboard: () => import("./pages/student/StudentDashboardPage"),
  studentResults: () => import("./pages/student/StudentResultsPage"),
  studentAttendance: () => import("./pages/student/StudentAttendancePage"),
  studentHistory: () => import("./pages/student/StudentHistoryPage"),
  studentProfile: () => import("./pages/student/StudentProfilePage"),
};

const lazyNamed = (key, name) =>
  lazy(() => importers[key]().then((mod) => ({ default: mod[name] })));

const DashboardPage = lazyNamed("dashboard", "DashboardPage");
const StudentsPage = lazyNamed("students", "StudentsPage");
const ExamsPage = lazyNamed("exams", "ExamsPage");
const RoomsPage = lazyNamed("rooms", "RoomsPage");
const RegistrationsPage = lazyNamed("registrations", "RegistrationsPage");
const SeatingPage = lazyNamed("seating", "SeatingPage");
const QrCodesPage = lazyNamed("qrCodes", "QrCodesPage");
const QrVerificationPage = lazyNamed("qrVerification", "QrVerificationPage");
const FaceIdPage = lazyNamed("faceId", "FaceIdPage");
const AttendancePage = lazyNamed("attendance", "AttendancePage");
const OnlineExamPage = lazyNamed("onlineExam", "OnlineExamPage");
const OnlineResultsPage = lazyNamed("onlineResults", "OnlineResultsPage");
const AnalyticsPage = lazyNamed("analytics", "AnalyticsPage");
const AdminManagementPage = lazyNamed("admins", "AdminManagementPage");
const PasswordChangePage = lazyNamed("passwordChange", "PasswordChangePage");

const StudentDashboardPage = lazyNamed("studentDashboard", "StudentDashboardPage");
const StudentExaminationsPage = lazyNamed("studentExams", "StudentExaminationsPage");
const StudentOnlineExamPage = lazyNamed("studentExamRun", "StudentOnlineExamPage");
const StudentResultsPage = lazyNamed("studentResults", "StudentResultsPage");
const StudentAttendancePage = lazyNamed("studentAttendance", "StudentAttendancePage");
const StudentHistoryPage = lazyNamed("studentHistory", "StudentHistoryPage");
const StudentProfilePage = lazyNamed("studentProfile", "StudentProfilePage");

const ADMIN_NAV = [
  { to: "/", label: "Today", icon: "dashboard", group: "Today", prefetch: "dashboard", end: true },
  { to: "/students", label: "Students", icon: "students", group: "People", prefetch: "students" },
  { to: "/registrations", label: "Registrations", icon: "registrations", group: "People", prefetch: "registrations" },
  { to: "/admins", label: "Admins", icon: "admin", group: "People", prefetch: "admins", superOnly: true },
  { to: "/exams", label: "Exams", icon: "exams", group: "Exams", prefetch: "exams" },
  { to: "/online-exams", label: "Online papers", icon: "online", group: "Exams", prefetch: "onlineExam" },
  { to: "/rooms", label: "Rooms", icon: "rooms", group: "Exams", prefetch: "rooms" },
  { to: "/seating", label: "Hall map", icon: "seating", group: "Halls", prefetch: "seating" },
  { to: "/attendance", label: "Attendance", icon: "attendance", group: "Halls", prefetch: "attendance" },
  { to: "/qr/generate", label: "Generate QR", icon: "qr", group: "QR", prefetch: "qrCodes" },
  { to: "/qr/scan", label: "Scan QR", icon: "scan", group: "QR", prefetch: "qrVerification" },
  { to: "/face-id/enroll", label: "Enroll Face ID", icon: "camera", group: "Face ID", prefetch: "faceId" },
  { to: "/face-id/verify", label: "Verify Face ID", icon: "search", group: "Face ID", prefetch: "faceId" },
  { to: "/online-results", label: "Results", icon: "results", group: "Insights", prefetch: "onlineResults" },
  { to: "/analytics", label: "Analytics", icon: "analytics", group: "Insights", prefetch: "analytics" },
];

const GROUP_ICONS = {
  Today: "dashboard",
  People: "students",
  Exams: "exams",
  Halls: "seating",
  QR: "qr",
  "Face ID": "camera",
  Insights: "analytics",
  Overview: "dashboard",
  "My exams": "exams",
  "My records": "results",
  Profile: "user",
};

const STUDENT_NAV = [
  { to: "/student", label: "Overview", icon: "dashboard", group: "Overview", prefetch: "studentDashboard", end: true },
  { to: "/student/exams", label: "My exams", icon: "exams", group: "My exams", prefetch: "studentExams" },
  { to: "/student/results", label: "My results", icon: "results", group: "My records", prefetch: "studentResults" },
  { to: "/student/attendance", label: "My attendance", icon: "attendance", group: "My records", prefetch: "studentAttendance" },
  { to: "/student/history", label: "Exam history", icon: "calendar", group: "My records", prefetch: "studentHistory" },
  { to: "/student/profile", label: "Profile", icon: "user", group: "Profile", prefetch: "studentProfile" },
];

const ADMIN_RESTRICTED_PATHS = [
  "/students",
  "/students/*",
  "/registrations",
  "/admins",
  "/exams",
  "/rooms",
  "/seating",
  "/attendance",
  "/qr",
  "/qr/*",
  "/face-id",
  "/face-id/*",
  "/qr-codes",
  "/qr-verification",
  "/online-exams",
  "/online-results",
  "/analytics",
];

function formatRoleLabel(role) {
  if (role === "SUPER_ADMIN") return "Super admin";
  if (role === "ADMIN") return "Admin";
  if (role === "STUDENT") return "Student";
  return role || "User";
}

function isAdminRole(user) {
  return user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
}

function passwordChangeRequired(user) {
  return user?.must_change_password === true || Number(user?.must_change_password) === 1;
}

function titleForPath(pathname, navItems) {
  const exact = navItems.find((item) => item.to === pathname);
  if (exact) return exact.label;
  if (pathname.startsWith("/student/exams/")) return "Online exam";
  return "ExamNova";
}

function prefetchRoute(key) {
  if (key && importers[key]) {
    importers[key]();
  }
}

function PermissionDenied({ roleNeeded = "Super admin", homePath = "/" }) {
  return (
    <section className="page-placeholder glass-card" role="alert">
      <Icon name="admin" size={28} />
      <h2>Permission denied</h2>
      <p>This area requires {roleNeeded} access. Contact the examination controller if you need permission.</p>
      <Link to={homePath} className="secondary-button small-button" style={{ marginTop: 12 }} viewTransition>
        Return home
      </Link>
    </section>
  );
}

function StudentExamRoute() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const numericId = Number(examId);

  const regQuery = useQuery({
    queryKey: queryKeys.myRegistrations,
    queryFn: getMyRegistrations,
  });

  const examFromState = location.state?.exam;
  const list = getList(regQuery.data, ["registrations", "data"]);
  const matched =
    examFromState && Number(examFromState.exam_id) === numericId
      ? examFromState
      : list.find((r) => Number(r.exam_id) === numericId) || { exam_id: numericId };

  return (
    <StudentOnlineExamPage
      exam={matched}
      onBack={() => navigate("/student/exams")}
    />
  );
}

function AppShell({
  currentUser,
  navItems,
  onLogout,
  onOpenPalette,
  children,
}) {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  const groups = useMemo(() => {
    const out = [];
    navItems.forEach((item) => {
      const groupName = item.group || item.label;
      let g = out.find((entry) => entry.name === groupName);
      if (!g) {
        g = { name: groupName, icon: GROUP_ICONS[groupName] || item.icon, items: [] };
        out.push(g);
      }
      g.items.push(item);
    });
    return out;
  }, [navItems]);

  const activeGroup = useMemo(() => {
    const found = groups.find((g) =>
      g.items.some((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
      )
    );
    return found || groups[0] || null;
  }, [groups, location.pathname]);

  const pageTitle = titleForPath(location.pathname, navItems);
  const homePath = isAdminRole(currentUser) ? "/" : "/student";
  const hasCustomHeader = location.pathname === "/" || location.pathname === "/student";
  const roleLabel = formatRoleLabel(currentUser?.role);
  const showMoreInBottomBar = groups.length > 5;
  const bottomGroups = showMoreInBottomBar ? groups.slice(0, 4) : groups;
  const mobileNavCount = showMoreInBottomBar ? 5 : Math.max(1, bottomGroups.length);

  return (
    <>
      <div className="glass-backdrop" aria-hidden="true" />
      <div className="app-layout">
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>

        {/* Floating thin frosted icon rail (desktop) */}
        <aside className="icon-rail" aria-label="Primary groups">
          <NavLink to={homePath} className="rail-brand-mark" aria-label="ExamNova home" viewTransition>
            <ExamNovaLogo size={40} />
          </NavLink>
          {groups.map((group) => {
            const first = group.items[0];
            const isActive = activeGroup?.name === group.name;
            return (
              <NavLink
                key={group.name}
                to={first.to}
                end={Boolean(first.end)}
                viewTransition
                className={`rail-btn${isActive ? " active" : ""}`}
                onMouseEnter={() => prefetchRoute(first.prefetch)}
                onFocus={() => prefetchRoute(first.prefetch)}
                aria-label={group.name}
                title={group.name}
              >
                <Icon name={group.icon} size={18} />
              </NavLink>
            );
          })}
          <span className="rail-spacer" aria-hidden="true" />
          <div className="rail-theme-btn">
            <ThemeToggle compact />
          </div>
        </aside>

        <div className="main-content">
          <header className="topbar">
            <NavLink to={homePath} className="topbar-brand" viewTransition>
              <span className="topbar-brand-mobile-mark" aria-hidden="true">
                <ExamNovaLogo size={34} />
              </span>
              <span>ExamNova</span>
            </NavLink>

            <nav className="top-pill-nav" aria-label="Main navigation">
              {groups.map((group) => {
                const first = group.items[0];
                const isActive = activeGroup?.name === group.name;
                return (
                  <NavLink
                    key={group.name}
                    to={first.to}
                    end={Boolean(first.end)}
                    viewTransition
                    className={`top-pill${isActive ? " active" : ""}`}
                    onMouseEnter={() => prefetchRoute(first.prefetch)}
                    onFocus={() => prefetchRoute(first.prefetch)}
                  >
                    {group.name}
                  </NavLink>
                );
              })}
            </nav>

            <div className="topbar-right">
              {isAdminRole(currentUser) && (
                <button
                  type="button"
                  className="palette-trigger"
                  onClick={onOpenPalette}
                  aria-label="Search pages, students, and exams"
                >
                  <Icon name="search" size={15} />
                  <span className="palette-trigger-label">Search</span>
                  <span className="kbd">Ctrl K</span>
                </button>
              )}

              <button
                type="button"
                className="mobile-menu-trigger"
                onClick={() => setMoreOpen(true)}
                aria-label="Open menu"
                aria-expanded={moreOpen}
              >
                <Icon name="menu" size={18} />
              </button>

              <div className="user-pill">
                <span className="user-initial" aria-hidden="true">
                  {(currentUser?.username || "U").charAt(0).toUpperCase()}
                </span>
                <div className="user-meta">
                  <strong>{currentUser?.username || "User"}</strong>
                  <span>{roleLabel}</span>
                </div>
                <button
                  type="button"
                  className="signout-pill"
                  onClick={onLogout}
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <Icon name="logout" size={16} />
                </button>
              </div>
            </div>
          </header>

          {activeGroup && activeGroup.items.length > 1 && (
            <nav className="sub-pill-nav" aria-label={`${activeGroup.name} pages`}>
              {activeGroup.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={Boolean(item.end)}
                  viewTransition
                  className={({ isActive }) => `sub-pill${isActive ? " active" : ""}`}
                  onMouseEnter={() => prefetchRoute(item.prefetch)}
                  onFocus={() => prefetchRoute(item.prefetch)}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          )}

          {!hasCustomHeader && (
            <div className="page-head-block">
              <h1 className="page-title-xl">{pageTitle}</h1>
            </div>
          )}

          <main id="main-content" className="page-content">
            <Suspense fallback={<DelayedSkeleton rows={5} delayMs={150} label="Loading page" />}>
              {children}
            </Suspense>
          </main>

          <footer className="app-footer">
            <span>ExamNova examination office</span>
            <span>Asia/Kolkata schedule time</span>
          </footer>
        </div>

        <nav
          className="mobile-bottom-nav"
          aria-label="Quick navigation"
          style={{ "--mobile-nav-count": mobileNavCount }}
        >
          {bottomGroups.map((group) => {
            const first = group.items[0];
            const isActive = activeGroup?.name === group.name;
            return (
              <NavLink
                key={group.name}
                to={first.to}
                end={Boolean(first.end)}
                viewTransition
                className={`mobile-nav-item${isActive ? " active" : ""}`}
                onMouseEnter={() => prefetchRoute(first.prefetch)}
              >
                <Icon name={group.icon} size={18} />
                <span>{group.name}</span>
              </NavLink>
            );
          })}
          {showMoreInBottomBar && (
            <button
              type="button"
              className={`mobile-nav-item${
                activeGroup && !bottomGroups.some((g) => g.name === activeGroup.name)
                  ? " active"
                  : ""
              }`}
              onClick={() => setMoreOpen(true)}
              aria-label="More navigation sections"
            >
              <Icon name="more" size={18} />
              <span>More</span>
            </button>
          )}
        </nav>

        <Drawer
          open={moreOpen}
          title="Navigation"
          onClose={() => setMoreOpen(false)}
          footer={
            <div className="button-row" style={{ width: "100%", justifyContent: "space-between" }}>
              <ThemeToggle />
              <button
                type="button"
                className="secondary-button small-button"
                onClick={() => {
                  setMoreOpen(false);
                  onLogout();
                }}
              >
                <Icon name="logout" size={15} />
                Sign out
              </button>
            </div>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={Boolean(item.end)}
                viewTransition
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  `btn ${isActive ? "btn--primary" : "btn--ghost"}`
                }
                style={{ justifyContent: "flex-start" }}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        </Drawer>
      </div>
    </>
  );
}

function AdminWorkspace({ currentUser, onLogout }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [paletteOpen, setPaletteOpen] = useState(false);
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

  useEffect(() => {
    function handleKey(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  // Independent TanStack Query hooks so one failed request never blanks a screen.
  const studentsQuery = useQuery({ queryKey: queryKeys.students, queryFn: getStudents });
  const examsQuery = useQuery({ queryKey: queryKeys.exams, queryFn: getExams });
  const roomsQuery = useQuery({ queryKey: queryKeys.rooms, queryFn: getRooms });
  const registrationsQuery = useQuery({ queryKey: queryKeys.registrations, queryFn: getRegistrations });
  const attendanceQuery = useQuery({
    queryKey: queryKeys.attendance(),
    queryFn: () => getAttendance(),
    refetchInterval: 5000,
  });

  const students = getList(studentsQuery.data, ["students", "data"]);
  const exams = getList(examsQuery.data, ["exams", "data"]);
  const rooms = getList(roomsQuery.data, ["rooms", "data"]);
  const registrations = getList(registrationsQuery.data, ["registrations", "data"]);
  const attendance = getList(attendanceQuery.data, ["attendance", "data"]);

  const offlineExams = useMemo(
    () => exams.filter((exam) => getExamMode(exam) === "OFFLINE"),
    [exams]
  );

  const effectiveSeatingExamId = useMemo(() => {
    if (
      selectedSeatingExamId &&
      offlineExams.some((e) => String(getExamId(e)) === String(selectedSeatingExamId))
    ) {
      return String(selectedSeatingExamId);
    }
    return offlineExams[0] ? String(getExamId(offlineExams[0])) : "";
  }, [offlineExams, selectedSeatingExamId]);

  const effectiveQrExamId = useMemo(() => {
    if (selectedQrExamId) return String(selectedQrExamId);
    const online = exams.find((e) => getExamMode(e) === "ONLINE");
    return exams[0] ? String(getExamId(online ?? exams[0])) : "";
  }, [exams, selectedQrExamId]);

  const seatingQuery = useQuery({
    queryKey: queryKeys.seating(effectiveSeatingExamId),
    queryFn: () => getSeatingAssignments(Number(effectiveSeatingExamId)),
    enabled: Boolean(effectiveSeatingExamId),
    refetchInterval: 5000,
  });

  const assignments = getList(seatingQuery.data, ["assignments", "seating", "data"]);
  const selectedOfflineExam =
    offlineExams.find((e) => String(getExamId(e)) === effectiveSeatingExamId) || null;

  const dashboardData = useMemo(
    () => ({ students, exams, rooms, registrations, assignments, attendance }),
    [students, exams, rooms, registrations, assignments, attendance]
  );

  const invalidateStudents = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.students }),
    [queryClient]
  );
  const invalidateExams = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.exams });
    queryClient.invalidateQueries({ queryKey: queryKeys.summary });
  }, [queryClient]);
  const invalidateRooms = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.rooms }),
    [queryClient]
  );
  const invalidateRegistrations = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.registrations });
    queryClient.invalidateQueries({ queryKey: queryKeys.summary });
  }, [queryClient]);

  async function handleGenerateSeating() {
    if (!selectedOfflineExam) {
      setSeatingError("No offline examination is available for seating generation.");
      return;
    }
    const examId = Number(getExamId(selectedOfflineExam));
    try {
      setGeneratingSeating(true);
      setSeatingMessage("");
      setSeatingError("");
      const result = await generateSeating(examId);
      await queryClient.invalidateQueries({ queryKey: queryKeys.seating(String(examId)) });
      queryClient.invalidateQueries({ queryKey: queryKeys.summary });
      const msg = result.message ?? "Seating generated.";
      setSeatingMessage(msg);
      pushToast(msg, "success");
    } catch (error) {
      setSeatingError(error.message ?? "Unable to generate seating assignments.");
    } finally {
      setGeneratingSeating(false);
    }
  }

  async function handleGenerateQrCodes() {
    if (!effectiveQrExamId) {
      setQrError("Select an examination first.");
      return;
    }
    try {
      setGeneratingQr(true);
      setQrMessage("");
      setQrError("");
      setQrCodes([]);
      const result = await generateQrCodes(Number(effectiveQrExamId));
      const generated = getList(result, ["qr_codes", "data"]);
      setQrCodes(generated);
      queryClient.invalidateQueries({ queryKey: queryKeys.qrCodes(String(effectiveQrExamId)) });
      const msg = result.message ?? `${generated.length} QR hall cards generated.`;
      setQrMessage(msg);
      pushToast(msg, "success");
    } catch (error) {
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance() });
      const msg = result.message ?? "Attendance recorded.";
      setManualAttendanceMessage(msg);
      pushToast(msg, "success");
    } catch (error) {
      setManualAttendanceError(error.message ?? "Unable to mark attendance.");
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance() });
      const msg = result.message ?? "Attendance updated.";
      setAttendanceCorrectionMessage(msg);
      pushToast(msg, "success");
    } catch (error) {
      setAttendanceCorrectionError(error.message ?? "Unable to update attendance.");
    } finally {
      setCorrectingAttendanceKey(null);
    }
  }

  const navItems = useMemo(
    () => ADMIN_NAV.filter((item) => !item.superOnly || currentUser?.role === "SUPER_ADMIN"),
    [currentUser?.role]
  );

  const sectionError =
    studentsQuery.isError || examsQuery.isError || roomsQuery.isError
      ? "Some data could not refresh. Working sections remain usable."
      : "";

  return (
    <>
      <AppShell
        currentUser={currentUser}
        navItems={navItems}
        onLogout={onLogout}
        onOpenPalette={() => setPaletteOpen(true)}
      >
        {sectionError && <InlineAlert tone="warning">{sectionError}</InlineAlert>}

        <Routes>
          <Route
            path="/"
            element={
              <DashboardPage
                data={dashboardData}
                loading={examsQuery.isLoading || roomsQuery.isLoading}
                offlineExams={offlineExams}
                selectedSeatingExamId={effectiveSeatingExamId}
                onSelectSeatingExam={setSelectedSeatingExamId}
              />
            }
          />
          <Route
            path="/students"
            element={
              <StudentsPage
                students={students}
                loading={studentsQuery.isLoading}
                error={studentsQuery.isError ? studentsQuery.error?.message : ""}
                registrations={registrations}
                assignments={assignments}
                onStudentsChanged={invalidateStudents}
              />
            }
          />
          <Route path="/students/new" element={<Navigate to="/students?add=1" replace />} />
          <Route
            path="/exams"
            element={<ExamsPage exams={exams} onExamCreated={invalidateExams} />}
          />
          <Route
            path="/rooms"
            element={<RoomsPage rooms={rooms} onRoomsChanged={invalidateRooms} />}
          />
          <Route
            path="/registrations"
            element={
              <RegistrationsPage
                registrations={registrations}
                students={students}
                exams={exams}
                onRegistrationCreated={invalidateRegistrations}
              />
            }
          />
          <Route
            path="/seating"
            element={
              <SeatingPage
                offlineExams={offlineExams}
                selectedExamId={effectiveSeatingExamId}
                onSelectExam={(id) => {
                  setSelectedSeatingExamId(id);
                  setSeatingMessage("");
                  setSeatingError("");
                }}
                selectedExam={selectedOfflineExam}
                assignments={assignments}
                rooms={rooms}
                students={students}
                attendance={attendance}
                onGenerateSeating={handleGenerateSeating}
                generatingSeating={generatingSeating}
                seatingMessage={seatingMessage}
                seatingError={seatingError}
                onMarkManualAttendance={handleMarkManualAttendance}
                onCorrectAttendance={handleCorrectAttendance}
                markingAttendanceKey={markingAttendanceKey}
                correctingAttendanceKey={correctingAttendanceKey}
              />
            }
          />
          <Route
            path="/qr/generate"
            element={
              <QrCodesPage
                exams={exams}
                students={students}
                selectedExamId={effectiveQrExamId}
                setSelectedExamId={(val) => {
                  setSelectedQrExamId(val);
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
            }
          />
          <Route
            path="/qr/scan"
            element={
              <QrVerificationPage
                students={students}
                exams={exams}
                onAttendanceUpdated={() => {
                  queryClient.invalidateQueries({ queryKey: queryKeys.attendance() });
                  queryClient.invalidateQueries({ queryKey: queryKeys.summary });
                }}
              />
            }
          />
          <Route path="/qr" element={<Navigate to="/qr/generate" replace />} />
          <Route path="/face-id" element={<Navigate to="/face-id/enroll" replace />} />
          <Route
            path="/face-id/enroll"
            element={<FaceIdPage key="enroll" mode="enroll" students={students} exams={exams} />}
          />
          <Route
            path="/face-id/verify"
            element={<FaceIdPage key="verify" mode="verify" students={students} exams={exams} />}
          />
          <Route path="/qr-codes" element={<Navigate to="/qr/generate" replace />} />
          <Route path="/qr-verification" element={<Navigate to="/qr/scan" replace />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/admin/login" element={<Navigate to="/" replace />} />
          <Route path="/student/login" element={<Navigate to="/" replace />} />
          <Route
            path="/attendance"
            element={
              <AttendancePage
                attendance={attendance}
                exams={exams}
                students={students}
                registrations={registrations}
                onMarkManualAttendance={handleMarkManualAttendance}
                onCorrectAttendance={handleCorrectAttendance}
                markingAttendanceKey={markingAttendanceKey}
                correctingAttendanceKey={correctingAttendanceKey}
                manualAttendanceMessage={manualAttendanceMessage}
                manualAttendanceError={manualAttendanceError}
                attendanceCorrectionMessage={attendanceCorrectionMessage}
                attendanceCorrectionError={attendanceCorrectionError}
              />
            }
          />
          <Route
            path="/online-exams"
            element={<OnlineExamPage exams={exams} students={students} registrations={registrations} />}
          />
          <Route
            path="/online-results"
            element={<OnlineResultsPage exams={exams} registrations={registrations} />}
          />
          <Route
            path="/analytics"
            element={<AnalyticsPage exams={exams} students={students} />}
          />
          <Route
            path="/admins"
            element={
              currentUser?.role === "SUPER_ADMIN" ? (
                <AdminManagementPage />
              ) : (
                <PermissionDenied roleNeeded="Super admin" homePath="/" />
              )
            }
          />
          <Route path="/student/*" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFoundPage homePath="/" />} />
        </Routes>
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        pages={navItems}
        students={students}
        exams={exams}
        onSelectPage={(to) => navigate(to, { viewTransition: true })}
        onSelectStudent={(s) =>
          navigate(`/students?q=${encodeURIComponent(s.register_number || s.full_name || "")}`, {
            viewTransition: true,
          })
        }
        onSelectExam={(e) =>
          navigate(getExamMode(e) === "OFFLINE" ? `/seating?exam=${e.exam_id}` : "/online-exams", {
            viewTransition: true,
          })
        }
      />
    </>
  );
}

function StudentWorkspace({ currentUser, onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isExamRoute = /^\/student\/exams\/\d+/.test(location.pathname);

  // Full-screen distraction-free exam mode: no sidebar, no bottom bar, no logout.
  if (isExamRoute) {
    return (
      <Suspense fallback={<DelayedSkeleton rows={6} delayMs={150} label="Loading examination" />}>
        <Routes>
          <Route path="/student/exams/:examId" element={<StudentExamRoute />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <AppShell
      currentUser={currentUser}
      navItems={STUDENT_NAV}
      onLogout={onLogout}
    >
      <Routes>
        <Route path="/" element={<Navigate to="/student" replace />} />
        <Route path="/login" element={<Navigate to="/student" replace />} />
        <Route path="/admin/login" element={<Navigate to="/student" replace />} />
        <Route path="/student/login" element={<Navigate to="/student" replace />} />
        <Route path="/student/dashboard" element={<Navigate to="/student" replace />} />
        <Route
          path="/student"
          element={<StudentDashboardPage currentUser={currentUser} />}
        />
        <Route
          path="/student/exams"
          element={
            <StudentExaminationsPage
              onStartExam={(registration) =>
                navigate(`/student/exams/${registration.exam_id}`, {
                  state: { exam: registration },
                  viewTransition: true,
                })
              }
            />
          }
        />
        <Route path="/student/results" element={<StudentResultsPage />} />
        <Route path="/student/attendance" element={<StudentAttendancePage />} />
        <Route path="/student/history" element={<StudentHistoryPage />} />
        <Route path="/student/profile" element={<StudentProfilePage />} />
        {ADMIN_RESTRICTED_PATHS.map((restrictedPath) => (
          <Route
            key={restrictedPath}
            path={restrictedPath}
            element={<PermissionDenied roleNeeded="Administrator" homePath="/student" />}
          />
        ))}
        <Route path="*" element={<NotFoundPage homePath="/student" />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      try {
        const user = await getCurrentUser();
        if (!cancelled && user) setCurrentUser(user);
      } catch (error) {
        console.error("Session validation error:", error);
        if (!cancelled) {
          setSessionError("Could not verify your session. Check that the server is running and sign in again.");
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    checkSession();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleLoginSuccess(user) {
    setCurrentUser(user);
    setSessionError("");
    if (user?.role === "STUDENT") {
      navigate("/student", { replace: true });
    } else {
      navigate("/", { replace: true });
    }
  }

  function handlePasswordChanged() {
    setCurrentUser((prev) => ({ ...prev, must_change_password: false }));
  }

  function handleLogout() {
    const wasStudent = currentUser?.role === "STUDENT";
    logoutUser();
    queryClient.clear();
    setCurrentUser(null);
    navigate(wasStudent ? "/student/login" : "/admin/login", { replace: true });
  }

  return (
    <>
      <StatusBanners />
      {authLoading ? (
        <div className="login-page">
          <div className="auth-loading" role="status">
            <span className="brand-mark">
              <ExamNovaLogo size={44} />
            </span>
            <p>Checking session</p>
          </div>
        </div>
      ) : !currentUser ? (
        <div className="login-unauth-shell">
          {sessionError && (
            <div className="global-banner global-banner--error" role="alert">
              {sessionError}
            </div>
          )}
          <LoginIntro />
          <Routes>
            <Route path="/" element={<Login key="chooser" portal={null} onLoginSuccess={handleLoginSuccess} />} />
            <Route path="/login" element={<Login key="chooser" portal={null} onLoginSuccess={handleLoginSuccess} />} />
            <Route path="/admin/login" element={<Login key="admin" portal="admin" onLoginSuccess={handleLoginSuccess} />} />
            <Route path="/student/login" element={<Login key="student" portal="student" onLoginSuccess={handleLoginSuccess} />} />
            <Route path="/student/*" element={<Navigate to="/student/login" replace />} />
            <Route path="*" element={<Navigate to="/admin/login" replace />} />
          </Routes>
        </div>
      ) : passwordChangeRequired(currentUser) ? (
        <Suspense fallback={<DelayedSkeleton rows={4} delayMs={150} label="Opening account" />}>
          <PasswordChangePage
            currentUser={currentUser}
            onPasswordChanged={handlePasswordChanged}
            onLogout={handleLogout}
          />
        </Suspense>
      ) : currentUser.role === "STUDENT" ? (
        <StudentWorkspace currentUser={currentUser} onLogout={handleLogout} />
      ) : (
        <AdminWorkspace currentUser={currentUser} onLogout={handleLogout} />
      )}
    </>
  );
}
