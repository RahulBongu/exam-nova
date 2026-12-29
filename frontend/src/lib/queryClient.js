import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => {
        if (error?.status === 401 || error?.status === 403 || error?.status === 404) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

export const queryKeys = {
  summary: ["dashboard", "summary"],
  insights: ["dashboard", "insights"],
  students: ["students"],
  exams: ["exams"],
  rooms: ["rooms"],
  registrations: ["registrations"],
  attendance: (examId = "") => ["attendance", String(examId || "all")],
  seating: (examId) => ["seating", String(examId || "")],
  qrCodes: (examId) => ["qrCodes", String(examId || "")],
  faceProfiles: ["faceId", "profiles"],
  myRegistrations: ["student", "registrations"],
  myProfile: ["student", "profile"],
  myAttendance: ["student", "attendance"],
  myResults: ["student", "results"],
  myHistory: ["student", "history"],
  studentResult: (examId) => ["student", "result", String(examId || "")],
  analyticsOverview: (passing) => ["analytics", "overview", Number(passing)],
  analyticsExam: (examId, passing) => ["analytics", "exam", String(examId), Number(passing)],
  examResults: (examId) => ["results", "exam", String(examId)],
  admins: ["admins"],
};
