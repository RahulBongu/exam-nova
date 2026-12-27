import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getStudentExamQuestions,
  startExamAttempt,
  getStudentExamAttempt,
  saveExamAnswer,
  submitExamAttempt,
  recordProctoringEvent,
} from "../../api";
import { getList, formatTime, formatDate } from "../../lib/utils";
import { EmptyState, InlineAlert, SeatGrid, StatusBadge } from "../../components/ui";
import { FaceMonitor } from "../../components/exam/FaceMonitor";
import { Icon } from "../../components/icons";

function formatRemaining(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

function readSessionJson(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeSessionJson(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function StudentOnlineExamPage({ exam, onBack }) {
  const examId = Number(exam?.exam_id);
  const markedKey = `examnova_marked_${examId}`;

  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [confirmedAnswers, setConfirmedAnswers] = useState({});
  const [marked, setMarked] = useState(() => readSessionJson(markedKey, {}));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [reviewMode, setReviewMode] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingCountByQ, setSavingCountByQ] = useState({});
  const [failedSaves, setFailedSaves] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [examStarted, setExamStarted] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [serverEndsAtMs, setServerEndsAtMs] = useState(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [timeWarning, setTimeWarning] = useState("");
  const [proctorWarnings, setProctorWarnings] = useState(0);
  const [proctorBanner, setProctorBanner] = useState("");
  const [preGrantedStream, setPreGrantedStream] = useState(null);

  const desiredRef = useRef({});
  const confirmedRef = useRef({});
  const inFlightRef = useRef(new Set());
  const retryTimersRef = useRef({});
  const retryAttemptsRef = useRef({});
  const autoSubmittedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const warnedMarksRef = useRef(new Set());

  const unsentKey = attemptId ? `examnova_unsent_${attemptId}` : null;

  // Track offline state during exam mode.
  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Persist marked-for-review flags across refresh.
  useEffect(() => {
    writeSessionJson(markedKey, marked);
  }, [markedKey, marked]);

  const currentQuestion = questions[currentIndex];
  const currentQid = currentQuestion
    ? String(currentQuestion.question_id ?? currentQuestion.id)
    : null;

  const answeredCount = useMemo(
    () => questions.filter((q) => Boolean(selectedAnswers[String(q.question_id ?? q.id)])).length,
    [questions, selectedAnswers]
  );
  const unansweredList = useMemo(
    () =>
      questions
        .map((q, index) => ({ q, index, qid: String(q.question_id ?? q.id) }))
        .filter((item) => !selectedAnswers[item.qid]),
    [questions, selectedAnswers]
  );
  const markedList = useMemo(
    () =>
      questions
        .map((q, index) => ({ q, index, qid: String(q.question_id ?? q.id) }))
        .filter((item) => Boolean(marked[item.qid])),
    [questions, marked]
  );

  const activeSaveCount = useMemo(
    () => Object.values(savingCountByQ).reduce((sum, n) => sum + n, 0),
    [savingCountByQ]
  );
  const failedQuestionIds = useMemo(() => Object.keys(failedSaves), [failedSaves]);
  const hasUnsaved = activeSaveCount > 0 || failedQuestionIds.length > 0;

  const persistUnsent = useCallback(() => {
    if (!unsentKey) return;
    const pending = {};
    Object.entries(desiredRef.current).forEach(([k, v]) => {
      if (v && confirmedRef.current[k] !== v) {
        pending[k] = v;
      }
    });
    if (Object.keys(pending).length > 0) {
      writeSessionJson(unsentKey, pending);
    } else {
      try {
        sessionStorage.removeItem(unsentKey);
      } catch {
        // ignore
      }
    }
  }, [unsentKey]);

  const syncServerClock = useCallback((serverNowIso, endsAtIso) => {
    const serverNowMs = Date.parse(serverNowIso || "");
    const endsMs = Date.parse(endsAtIso || "");
    if (Number.isFinite(serverNowMs) && Number.isFinite(endsMs)) {
      const offset = serverNowMs - Date.now();
      setClockOffsetMs(offset);
      setServerEndsAtMs(endsMs);
      setRemainingSeconds(Math.max(0, Math.floor((endsMs - serverNowMs) / 1000)));
    }
  }, []);

  const performSubmit = useCallback(
    async ({ auto = false } = {}) => {
      if (!attemptId || submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      setSubmitting(true);
      setError("");
      try {
        const result = await submitExamAttempt(attemptId);
        try {
          if (unsentKey) sessionStorage.removeItem(unsentKey);
          sessionStorage.removeItem(markedKey);
        } catch {
          // ignore
        }
        setExamResult(result);
        setExamStarted(false);
        setReviewMode(false);
        setMessage(
          auto
            ? "Time ended. Your examination was submitted."
            : result.message || "Examination submitted."
        );
      } catch (submitError) {
        if (auto && submitError?.status === 409) {
          setExamStarted(false);
          setReviewMode(false);
          setError(
            submitError.message ||
              "Time ended. Any saved answers will be submitted automatically."
          );
        } else {
          setError(submitError.message || "Unable to submit the examination.");
        }
      } finally {
        setSubmitting(false);
        submitInFlightRef.current = false;
      }
    },
    [attemptId, markedKey, unsentKey]
  );

  // Server-authoritative countdown + warnings at 10, 5, and 1 minute.
  useEffect(() => {
    if (!examStarted || serverEndsAtMs === null) return undefined;

    function tick() {
      const remaining = Math.max(
        0,
        Math.floor((serverEndsAtMs - (Date.now() + clockOffsetMs)) / 1000)
      );
      setRemainingSeconds(remaining);

      if (remaining <= 60 && remaining > 0 && !warnedMarksRef.current.has(1)) {
        warnedMarksRef.current.add(1);
        setTimeWarning("1 minute remaining. Finish and submit now.");
      } else if (remaining <= 300 && remaining > 60 && !warnedMarksRef.current.has(5)) {
        warnedMarksRef.current.add(5);
        setTimeWarning("5 minutes remaining.");
      } else if (remaining <= 600 && remaining > 300 && !warnedMarksRef.current.has(10)) {
        warnedMarksRef.current.add(10);
        setTimeWarning("10 minutes remaining.");
      }

      if (remaining === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        performSubmit({ auto: true });
      }
    }

    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [examStarted, serverEndsAtMs, clockOffsetMs, performSubmit]);

  const flushQuestionSave = useCallback(
    async function flush(questionKey) {
      if (!attemptId || inFlightRef.current.has(questionKey)) return;

      if (retryTimersRef.current[questionKey]) {
        window.clearTimeout(retryTimersRef.current[questionKey]);
        delete retryTimersRef.current[questionKey];
      }

      inFlightRef.current.add(questionKey);
      setSavingCountByQ((prev) => ({
        ...prev,
        [questionKey]: (prev[questionKey] || 0) + 1,
      }));

      try {
        while (true) {
          const targetOption = desiredRef.current[questionKey];
          if (!targetOption) break;
          if (confirmedRef.current[questionKey] === targetOption) {
            setFailedSaves((prev) => {
              if (!prev[questionKey]) return prev;
              const next = { ...prev };
              delete next[questionKey];
              return next;
            });
            retryAttemptsRef.current[questionKey] = 0;
            break;
          }

          try {
            const response = await saveExamAnswer(
              attemptId,
              Number(questionKey),
              targetOption
            );
            confirmedRef.current[questionKey] = targetOption;
            retryAttemptsRef.current[questionKey] = 0;
            setConfirmedAnswers((prev) => ({ ...prev, [questionKey]: targetOption }));
            setFailedSaves((prev) => {
              if (!prev[questionKey]) return prev;
              const next = { ...prev };
              delete next[questionKey];
              return next;
            });
            persistUnsent();
            if (response?.server_now && response?.ends_at) {
              syncServerClock(response.server_now, response.ends_at);
            }
            if (desiredRef.current[questionKey] === targetOption) break;
          } catch (err) {
            const tries = (retryAttemptsRef.current[questionKey] || 0) + 1;
            retryAttemptsRef.current[questionKey] = tries;
            setFailedSaves((prev) => ({
              ...prev,
              [questionKey]: {
                option: targetOption,
                error: err.message || `Could not save question ${questionKey}.`,
              },
            }));
            persistUnsent();
            // Exponential backoff retry (1s, 2s, 4s, up to 10s).
            if (tries <= 4 && !submitInFlightRef.current) {
              const delay = Math.min(10000, 1000 * 2 ** (tries - 1));
              retryTimersRef.current[questionKey] = window.setTimeout(() => {
                flush(questionKey);
              }, delay);
            }
            break;
          }
        }
      } finally {
        inFlightRef.current.delete(questionKey);
        setSavingCountByQ((prev) => {
          const count = (prev[questionKey] || 1) - 1;
          if (count <= 0) {
            const next = { ...prev };
            delete next[questionKey];
            return next;
          }
          return { ...prev, [questionKey]: count };
        });
      }
    },
    [attemptId, persistUnsent, syncServerClock]
  );

  // Clean up retry timers on unmount.
  useEffect(() => {
    const timers = retryTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  // Retry failed saves automatically when connection returns.
  useEffect(() => {
    if (!offline && attemptId && examStarted) {
      Object.keys(failedSaves).forEach((qid) => flushQuestionSave(qid));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  const handleSelectAnswer = useCallback(
    (questionId, option) => {
      if (!attemptId || !examStarted || submitting) return;
      const key = String(questionId);
      desiredRef.current[key] = option;
      setSelectedAnswers((prev) => ({ ...prev, [key]: option }));
      setFailedSaves((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      persistUnsent();
      flushQuestionSave(key);
    },
    [attemptId, examStarted, submitting, persistUnsent, flushQuestionSave]
  );

  const toggleMark = useCallback((qid) => {
    if (!qid) return;
    setMarked((prev) => ({ ...prev, [qid]: !prev[qid] }));
  }, []);

  // Keyboard shortcuts during active exam: A-D select, Left/Right navigate, M mark.
  useEffect(() => {
    if (!examStarted || reviewMode) return undefined;
    function onKeyDown(event) {
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const upper = event.key.toUpperCase();
      if (["A", "B", "C", "D"].includes(upper) && currentQuestion) {
        const optionKey = `option_${upper.toLowerCase()}`;
        if (currentQuestion[optionKey] !== undefined && currentQuestion[optionKey] !== null) {
          event.preventDefault();
          handleSelectAnswer(currentQid, upper);
        }
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (upper === "M" && currentQid) {
        event.preventDefault();
        toggleMark(currentQid);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [examStarted, reviewMode, currentQuestion, currentQid, questions.length, handleSelectAnswer, toggleMark]);

  const handleProctorWarning = useCallback(
    async (eventType, bannerMessage, detail) => {
      setProctorWarnings((n) => n + 1);
      setProctorBanner(bannerMessage);
      if (!attemptId) return;
      try {
        const res = await recordProctoringEvent(attemptId, eventType, detail);
        if (typeof res?.warning_count === "number") {
          setProctorWarnings(res.warning_count);
        }
      } catch {
        // Keep local warning visible even if network drops briefly.
      }
    },
    [attemptId]
  );

  const handleCameraIssue = useCallback(
    (eventType, detail) => {
      if (!attemptId) return;
      recordProctoringEvent(attemptId, eventType, detail).catch(() => {});
    },
    [attemptId]
  );

  const handleStartExam = async () => {
    if (!Number.isInteger(examId) || examId <= 0) {
      setError("A valid examination ID was not provided.");
      return;
    }

    setLoadingExam(true);
    setError("");
    setFailedSaves({});
    setSavingCountByQ({});
    setMessage("");
    setTimeWarning("");
    setProctorWarnings(0);
    setProctorBanner("");
    autoSubmittedRef.current = false;
    warnedMarksRef.current.clear();
    inFlightRef.current.clear();

    // Request camera permission right when the student clicks Start (keeps stream ready for exam).
    let capturedStream = null;
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        capturedStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
          audio: false,
        });
      } catch {
        capturedStream = null;
      }
    }
    setPreGrantedStream(capturedStream);

    try {
      const attemptResponse = await startExamAttempt(examId);
      const newAttemptId = attemptResponse?.attempt_id;
      if (!newAttemptId) throw new Error("The server did not return an attempt ID.");

      const attemptDetails = await getStudentExamAttempt(newAttemptId);
      const serverAnswers =
        attemptDetails?.saved_answers && typeof attemptDetails.saved_answers === "object"
          ? attemptDetails.saved_answers
          : {};

      const questionsResponse = await getStudentExamQuestions(examId);
      const questionList = getList(questionsResponse, ["questions", "data"]);
      if (questionList.length === 0) {
        throw new Error("No questions are available for this examination.");
      }

      // Restore any unsent answers saved in sessionStorage across a refresh.
      const unsentSaved = readSessionJson(`examnova_unsent_${newAttemptId}`, {});
      const mergedAnswers = { ...serverAnswers, ...unsentSaved };

      desiredRef.current = { ...mergedAnswers };
      confirmedRef.current = { ...serverAnswers };
      setAttemptId(newAttemptId);
      setQuestions(questionList);
      setSelectedAnswers({ ...mergedAnswers });
      setConfirmedAnswers({ ...serverAnswers });
      setCurrentIndex(0);
      setReviewMode(false);

      syncServerClock(
        attemptDetails?.server_now ?? attemptResponse?.server_now,
        attemptDetails?.ends_at ?? attemptResponse?.ends_at
      );

      setExamStarted(true);
      if (Object.keys(unsentSaved).length > 0) {
        setMessage("Restored unsent answers from your last session. Retrying save now.");
        Object.keys(unsentSaved).forEach((qid) => {
          window.setTimeout(() => flushQuestionSave(qid), 50);
        });
      }
    } catch (startError) {
      if (capturedStream) {
        capturedStream.getTracks().forEach((track) => track.stop());
      }
      setPreGrantedStream(null);
      setError(startError.message || "Unable to start the examination.");
    } finally {
      setLoadingExam(false);
    }
  }

  function handleRetryFailed() {
    Object.entries(failedSaves).forEach(([qid, entry]) => {
      if (entry?.option) {
        desiredRef.current[qid] = entry.option;
        flushQuestionSave(qid);
      }
    });
  }

  const saveState = activeSaveCount > 0 ? "saving" : failedQuestionIds.length > 0 ? "error" : "saved";
  const firstFailed = failedQuestionIds.length ? failedSaves[failedQuestionIds[0]] : null;
  const clockClass =
    remainingSeconds !== null && remainingSeconds <= 60
      ? "exam-clock exam-clock--critical"
      : remainingSeconds !== null && remainingSeconds <= 600
        ? "exam-clock exam-clock--warn"
        : "exam-clock";

  const mapSeats = useMemo(
    () =>
      questions.map((q, index) => {
        const qid = String(q.question_id ?? q.id);
        const answered = Boolean(selectedAnswers[qid]);
        const isMarked = Boolean(marked[qid]);
        return {
          key: qid,
          index,
          label: String(index + 1),
          state: answered ? "answered" : "empty",
          marked: isMarked,
          current: !reviewMode && index === currentIndex,
          ariaLabel: `Question ${index + 1}, ${isMarked ? "marked for review, " : ""}${answered ? "answered" : "unanswered"}`,
        };
      }),
    [questions, selectedAnswers, marked, reviewMode, currentIndex]
  );

  // Readiness screen before exam starts
  if (!examStarted && !examResult) {
    return (
      <div className="exam-shell">
        <header className="exam-header">
          <span className="exam-header-title">
            {exam?.exam_name || `Examination ${exam?.exam_id}`}
          </span>
          <button type="button" className="secondary-button small-button" onClick={onBack}>
            <Icon name="arrowLeft" size={15} />
            Back to my exams
          </button>
        </header>
        <div className="review-container">
          <div className="ledger-sheet">
            <div className="sheet-header">
              <h2>Examination readiness</h2>
              <StatusBadge tone="neutral">Timed online paper</StatusBadge>
            </div>
            <div className="sheet-body">
              {error && <InlineAlert tone="error">{error}</InlineAlert>}
              <div className="hall-detail-list" style={{ marginBottom: 20 }}>
                <div className="hall-detail-row">
                  <span>Date</span>
                  <strong>{formatDate(exam?.exam_date)}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Window</span>
                  <strong>
                    {formatTime(exam?.start_time)} – {formatTime(exam?.end_time)}
                  </strong>
                </div>
                <div className="hall-detail-row">
                  <span>Controls</span>
                  <strong>Keys A–D select, arrows move, M marks for review</strong>
                </div>
              </div>
              <p className="field-hint" style={{ marginBottom: 18 }}>
                Navigation and logout are hidden while the attempt is active. Answers save automatically and unsent choices retry if your connection drops.
              </p>
              <p className="field-hint" style={{ marginBottom: 18 }}>
                <strong>Camera check:</strong> Your browser will request webcam access to check that your face stays centered during the exam. Processing runs locally in your browser—video is never recorded or uploaded. Only brief warning flags (looking away, no face, or multiple faces) are logged for examination office review.
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={handleStartExam}
                disabled={loadingExam}
              >
                {loadingExam ? "Starting examination..." : "Start examination"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Calm confirmation + animated score reveal
  if (examResult) {
    return (
      <div className="exam-shell">
        <header className="exam-header">
          <span className="exam-header-title">
            {exam?.exam_name || `Examination ${exam?.exam_id}`}
          </span>
          <StatusBadge tone="success">Submitted</StatusBadge>
        </header>
        <div className="review-container">
          <div className="ledger-sheet">
            <div className="sheet-body" style={{ textAlign: "center", padding: "48px 24px" }}>
              <p className="today-label">{message || "Your examination has been recorded."}</p>
              <p className="score-reveal">
                {examResult.score ?? "—"} / {examResult.total_marks ?? "—"}
              </p>
              {examResult.percentage != null && (
                <p style={{ fontSize: 16, color: "var(--muted)", marginTop: 8 }}>
                  {examResult.percentage}% score
                </p>
              )}
              <div style={{ marginTop: 28 }}>
                <button type="button" className="primary-button" onClick={onBack}>
                  Back to my exams
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Review before submit view
  if (reviewMode) {
    return (
      <div className="exam-shell">
        <header className="exam-header">
          <div className="exam-header-left">
            <span className="exam-header-title">
              {exam?.exam_name || `Examination ${exam?.exam_id}`}
            </span>
          </div>
          <div className="exam-header-right">
            {remainingSeconds !== null && (
              <span className={clockClass} role="timer" aria-label={`Time remaining ${formatRemaining(remainingSeconds)}`}>
                {formatRemaining(remainingSeconds)}
              </span>
            )}
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => setReviewMode(false)}
            >
              Return to question
            </button>
          </div>
        </header>

        {offline && (
          <div className="exam-offline-banner" role="alert">
            You are offline. Answers are stored locally and will sync before submission.
          </div>
        )}

        <main className="review-container">
          <div>
            <h2 className="font-display" style={{ fontSize: 38, marginBottom: 4 }}>
              Review before submit
            </h2>
            <p className="sheet-meta">
              Check your responses before final submission. Select any tile to return to that question.
            </p>
          </div>

          {firstFailed && (
            <InlineAlert
              tone="error"
              action={
                <button type="button" className="secondary-button small-button" onClick={handleRetryFailed}>
                  Retry save
                </button>
              }
            >
              {firstFailed.error}
            </InlineAlert>
          )}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}

          <div className="stats-grid">
            <div className="stat-card">
              <p>Answered</p>
              <h2>{answeredCount}</h2>
              <small>out of {questions.length}</small>
            </div>
            <div className="stat-card">
              <p>Unanswered</p>
              <h2>{unansweredList.length}</h2>
            </div>
            <div className="stat-card">
              <p>Marked for review</p>
              <h2>{markedList.length}</h2>
            </div>
          </div>

          <div className="hall-canvas">
            <SeatGrid
              seats={mapSeats}
              columns={Math.min(10, Math.max(5, Math.ceil(questions.length / 2)))}
              onSelectSeat={(seat) => {
                setCurrentIndex(seat.index);
                setReviewMode(false);
              }}
              ariaLabel="Question summary map"
            />
            <div className="hall-legend">
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--present" aria-hidden="true" />
                Answered
              </span>
              <span className="legend-item">
                <span className="legend-swatch" aria-hidden="true" />
                Unanswered
              </span>
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--marked" aria-hidden="true" />
                Marked for review
              </span>
            </div>
          </div>

          {unansweredList.length > 0 || markedList.length > 0 ? (
            <div className="review-list">
              {unansweredList.map((item) => (
                <div className="review-item" key={`u-${item.qid}`}>
                  <span>Question {item.index + 1} — Unanswered</span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => {
                      setCurrentIndex(item.index);
                      setReviewMode(false);
                    }}
                  >
                    Jump
                  </button>
                </div>
              ))}
              {markedList.map((item) => (
                <div className="review-item" key={`m-${item.qid}`}>
                  <span>Question {item.index + 1} — Marked for review</span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => {
                      setCurrentIndex(item.index);
                      setReviewMode(false);
                    }}
                  >
                    Jump
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="ledger-sheet">
              <EmptyState
                icon="check"
                title="All questions answered"
                message="You have answered every question and have none marked for review."
              />
            </div>
          )}

          <div className="review-footer">
            <span className="sheet-meta">
              {hasUnsaved
                ? "Waiting for pending answer saves to finish before submitting."
                : unansweredList.length > 0
                  ? `${unansweredList.length} ${unansweredList.length === 1 ? "question is" : "questions are"} unanswered.`
                  : "Ready to submit."}
            </span>
            <div className="button-row">
              <button type="button" className="secondary-button" onClick={() => setReviewMode(false)}>
                Return to exam
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={submitting || hasUnsaved}
                onClick={() => performSubmit({ auto: false })}
              >
                {submitting ? "Submitting..." : "Submit examination"}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Active full-screen question view
  return (
    <div className="exam-shell">
      <header className="exam-header">
        <div className="exam-header-left">
          <span className="exam-header-title">
            {exam?.exam_name || `Examination ${exam?.exam_id}`}
          </span>
          <span className="exam-header-progress">
            Question {currentIndex + 1} of {questions.length}
          </span>
          <span className={`save-chip save-chip--${saveState}`} role="status" aria-live="polite">
            {saveState === "saving"
              ? "Saving..."
              : saveState === "error"
                ? "Save failed"
                : "Saved"}
          </span>
        </div>

        <div className="exam-header-right">
          {remainingSeconds !== null && (
            <span
              className={clockClass}
              role="timer"
              aria-label={`Time remaining ${formatRemaining(remainingSeconds)}`}
            >
              {formatRemaining(remainingSeconds)}
            </span>
          )}
          <button
            type="button"
            className="primary-button small-button"
            onClick={() => setReviewMode(true)}
            disabled={submitting}
          >
            Review and submit
          </button>
        </div>
      </header>

      {offline && (
        <div className="exam-offline-banner" role="alert">
          You are offline. Chosen answers are kept safely in this browser and will sync automatically.
        </div>
      )}

      {timeWarning && (
        <div
          className="exam-offline-banner"
          role="status"
          aria-live="polite"
          style={{
            background: remainingSeconds <= 60 ? "var(--danger-bg)" : "var(--warning-bg)",
            color: remainingSeconds <= 60 ? "var(--danger-text)" : "var(--warning-text)",
          }}
        >
          {timeWarning}
        </div>
      )}

      {proctorBanner && (
        <div className="exam-proctor-banner" role="alert" aria-live="assertive">
          <span>
            Warning {proctorWarnings}: {proctorBanner}
          </span>
          <button type="button" onClick={() => setProctorBanner("")}>
            Dismiss
          </button>
        </div>
      )}

      <main className="exam-main">
        <div>
          {firstFailed && (
            <InlineAlert
              tone="error"
              action={
                <button type="button" className="secondary-button small-button" onClick={handleRetryFailed}>
                  Retry save
                </button>
              }
            >
              {firstFailed.error}
              {failedQuestionIds.length > 1 ? ` (${failedQuestionIds.length} unsaved)` : ""}
            </InlineAlert>
          )}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {message && <InlineAlert tone="success">{message}</InlineAlert>}

          <div className="exam-question-sheet">
            <div className="exam-question-head">
              <p className="exam-question-kicker">
                Question {currentIndex + 1}
                {currentQuestion?.marks !== undefined ? ` — ${currentQuestion.marks} mark${Number(currentQuestion.marks) === 1 ? "" : "s"}` : ""}
                {currentQid &&
                !savingCountByQ[currentQid] &&
                !failedSaves[currentQid] &&
                confirmedAnswers[currentQid] === selectedAnswers[currentQid] &&
                confirmedAnswers[currentQid]
                  ? " — Saved"
                  : ""}
              </p>
              <h2 className="exam-question-text">{currentQuestion?.question_text}</h2>
            </div>

            <fieldset className="exam-options">
              <legend className="sr-only">{currentQuestion?.question_text}</legend>
              {[
                ["A", currentQuestion?.option_a],
                ["B", currentQuestion?.option_b],
                ["C", currentQuestion?.option_c],
                ["D", currentQuestion?.option_d],
              ]
                .filter(([, val]) => val !== null && val !== undefined)
                .map(([option, text]) => {
                  const selected = selectedAnswers[currentQid] === option;
                  return (
                    <label
                      key={option}
                      className={`exam-option-row${selected ? " selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name={`student-question-${currentQid}`}
                        value={option}
                        checked={selected}
                        disabled={submitting}
                        onChange={() => handleSelectAnswer(currentQid, option)}
                      />
                      <span className="option-key">{option}</span>
                      <span>{text}</span>
                    </label>
                  );
                })}
            </fieldset>

            <div className="exam-actions">
              <div className="button-row">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  disabled={currentIndex === 0}
                >
                  <Icon name="arrowLeft" size={15} />
                  Previous
                </button>
                <button
                  type="button"
                  className={marked[currentQid] ? "primary-button" : "secondary-button"}
                  onClick={() => toggleMark(currentQid)}
                  aria-pressed={Boolean(marked[currentQid])}
                >
                  <Icon name="flag" size={15} />
                  {marked[currentQid] ? "Marked" : "Mark"}
                </button>
                <button
                  type="button"
                  className="secondary-button exam-mobile-map-toggle"
                  onClick={() => setMapOpen((o) => !o)}
                  aria-expanded={mapOpen}
                >
                  <Icon name="grid" size={15} />
                  {answeredCount}/{questions.length}
                </button>
              </div>

              <span className="exam-kbd-hint">A–D select, arrows move, M mark</span>

              <button
                type="button"
                className="primary-button"
                onClick={() =>
                  currentIndex >= questions.length - 1
                    ? setReviewMode(true)
                    : setCurrentIndex((i) => i + 1)
                }
              >
                {currentIndex >= questions.length - 1 ? "Review" : "Next"}
                <Icon name="arrowRight" size={15} />
              </button>
            </div>
          </div>
        </div>

        <aside
          className={`exam-map-panel${mapOpen ? " open" : ""}`}
          aria-label="Question map"
        >
          <div className="exam-map-head">
            <h3>Question map</h3>
            <span>{answeredCount} of {questions.length} answered</span>
          </div>
          <SeatGrid
            seats={mapSeats}
            compact
            columns={5}
            onSelectSeat={(seat) => {
              setCurrentIndex(seat.index);
              setMapOpen(false);
            }}
            ariaLabel="Jump to question"
          />
          <div className="hall-legend">
            <span className="legend-item">
              <span className="legend-swatch legend-swatch--present" aria-hidden="true" />
              Answered
            </span>
            <span className="legend-item">
              <span className="legend-swatch legend-swatch--marked" aria-hidden="true" />
              Marked
            </span>
            <span className="legend-item">
              <span className="legend-swatch" aria-hidden="true" />
              Unanswered
            </span>
          </div>

          <FaceMonitor
            active={examStarted && !examResult}
            warningCount={proctorWarnings}
            onWarning={handleProctorWarning}
            onCameraIssue={handleCameraIssue}
            initialStream={preGrantedStream}
          />
        </aside>
      </main>
    </div>
  );
}
