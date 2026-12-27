import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getStudentExamQuestions,
  startExamAttempt,
  getStudentExamAttempt,
  saveExamAnswer,
  submitExamAttempt,
} from "../../api";
import { getList, formatTime, formatDate } from "../../lib/utils";
import {
  ConfirmDialog,
  InlineAlert,
  StatCard,
  StatusBadge,
} from "../../components/common";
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

export function StudentOnlineExamPage({ exam, onBack }) {
  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [confirmedAnswers, setConfirmedAnswers] = useState({});
  const [marked, setMarked] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingCountByQuestion, setSavingCountByQuestion] = useState({});
  const [failedSaves, setFailedSaves] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [examStarted, setExamStarted] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [serverEndsAtMs, setServerEndsAtMs] = useState(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const desiredAnswersRef = useRef({});
  const lastConfirmedRef = useRef({});
  const inFlightQuestionsRef = useRef(new Set());
  const autoSubmittedRef = useRef(false);
  const submitInFlightRef = useRef(false);

  const examId = Number(exam?.exam_id);
  const currentQuestion = questions[currentIndex];
  const currentQuestionId =
    currentQuestion?.question_id ?? currentQuestion?.id ?? null;

  const answeredCount = useMemo(
    () => questions.filter((q) => selectedAnswers[q.question_id ?? q.id]).length,
    [questions, selectedAnswers]
  );
  const markedCount = Object.values(marked).filter(Boolean).length;
  const activeSaveCount = useMemo(
    () => Object.values(savingCountByQuestion).reduce((sum, n) => sum + n, 0),
    [savingCountByQuestion]
  );
  const failedQuestionIds = useMemo(
    () => Object.keys(failedSaves),
    [failedSaves]
  );
  const hasUnsavedChanges =
    activeSaveCount > 0 || failedQuestionIds.length > 0;

  const syncServerClock = useCallback((serverNowIso, endsAtIso) => {
    const serverNowMs = Date.parse(serverNowIso);
    const endsMs = Date.parse(endsAtIso);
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
      setConfirmOpen(false);
      setSubmitting(true);
      setError("");

      try {
        const result = await submitExamAttempt(attemptId);
        setExamResult(result);
        setExamStarted(false);
        setMessage(
          auto
            ? "Time ended. Your examination has been submitted."
            : result.message || "Examination submitted successfully."
        );
      } catch (submitError) {
        console.error("Student examination submission error:", submitError);
        if (auto && submitError?.status === 409) {
          setExamStarted(false);
          setError(
            submitError.message ||
              "The examination window has ended. Any saved answers will be submitted automatically."
          );
        } else {
          setError(submitError.message || "Unable to submit the examination.");
        }
      } finally {
        setSubmitting(false);
        submitInFlightRef.current = false;
      }
    },
    [attemptId]
  );

  // Server-authoritative countdown using server_now and ends_at; never adds a day.
  useEffect(() => {
    if (!examStarted || serverEndsAtMs === null) return undefined;

    function tick() {
      const serverNowEstimate = Date.now() + clockOffsetMs;
      const remaining = Math.max(
        0,
        Math.floor((serverEndsAtMs - serverNowEstimate) / 1000)
      );
      setRemainingSeconds(remaining);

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

  async function handleStartExam() {
    if (!Number.isInteger(examId) || examId <= 0) {
      setError("A valid examination ID was not provided.");
      return;
    }

    setLoadingExam(true);
    setError("");
    setFailedSaves({});
    setSavingCountByQuestion({});
    setMessage("");
    autoSubmittedRef.current = false;
    inFlightQuestionsRef.current.clear();

    try {
      // The backend identifies the logged-in student from their session token.
      const attemptResponse = await startExamAttempt(examId);
      const newAttemptId = attemptResponse?.attempt_id;

      if (!newAttemptId) {
        throw new Error("The server did not return an examination attempt ID.");
      }

      const attemptDetails = await getStudentExamAttempt(newAttemptId);
      const savedAnswers =
        attemptDetails?.saved_answers &&
        typeof attemptDetails.saved_answers === "object"
          ? attemptDetails.saved_answers
          : {};

      const questionsResponse = await getStudentExamQuestions(examId);
      const questionList = getList(questionsResponse, ["questions", "data"]);

      if (questionList.length === 0) {
        throw new Error("No questions are available for this examination.");
      }

      desiredAnswersRef.current = { ...savedAnswers };
      lastConfirmedRef.current = { ...savedAnswers };
      setAttemptId(newAttemptId);
      setQuestions(questionList);
      setSelectedAnswers({ ...savedAnswers });
      setConfirmedAnswers({ ...savedAnswers });
      setCurrentIndex(0);

      syncServerClock(
        attemptDetails?.server_now ?? attemptResponse?.server_now,
        attemptDetails?.ends_at ?? attemptResponse?.ends_at
      );

      setExamStarted(true);
      if (Object.keys(savedAnswers).length > 0) {
        setMessage(
          "Your unfinished examination has been resumed. Previously saved answers were restored."
        );
        setTimeout(() => setMessage(""), 8000);
      } else {
        setMessage("");
      }
    } catch (startError) {
      console.error("Student examination start error:", startError);
      setError(startError.message || "Unable to start the examination.");
    } finally {
      setLoadingExam(false);
    }
  }

  async function flushQuestionSave(questionKey) {
    if (!attemptId || inFlightQuestionsRef.current.has(questionKey)) return;

    inFlightQuestionsRef.current.add(questionKey);
    setSavingCountByQuestion((prev) => ({
      ...prev,
      [questionKey]: (prev[questionKey] || 0) + 1,
    }));

    try {
      while (true) {
        const targetOption = desiredAnswersRef.current[questionKey];
        if (!targetOption) break;
        if (lastConfirmedRef.current[questionKey] === targetOption) {
          setFailedSaves((prev) => {
            if (!prev[questionKey]) return prev;
            const next = { ...prev };
            delete next[questionKey];
            return next;
          });
          break;
        }

        try {
          const response = await saveExamAnswer(
            attemptId,
            Number(questionKey),
            targetOption
          );
          lastConfirmedRef.current[questionKey] = targetOption;
          setConfirmedAnswers((prev) => ({
            ...prev,
            [questionKey]: targetOption,
          }));
          setFailedSaves((prev) => {
            if (!prev[questionKey]) return prev;
            const next = { ...prev };
            delete next[questionKey];
            return next;
          });
          if (response?.server_now && response?.ends_at) {
            syncServerClock(response.server_now, response.ends_at);
          }
          // If the user picked another option while this request was in flight, loop.
          if (desiredAnswersRef.current[questionKey] === targetOption) {
            break;
          }
        } catch (err) {
          console.error("Student answer save error:", err);
          setFailedSaves((prev) => ({
            ...prev,
            [questionKey]: {
              option: targetOption,
              error:
                err.message ||
                `Unable to save your answer to question ${questionKey}. Try again.`,
            },
          }));
          break;
        }
      }
    } finally {
      inFlightQuestionsRef.current.delete(questionKey);
      setSavingCountByQuestion((prev) => {
        const count = (prev[questionKey] || 1) - 1;
        if (count <= 0) {
          const next = { ...prev };
          delete next[questionKey];
          return next;
        }
        return { ...prev, [questionKey]: count };
      });
    }
  }

  function handleSelectAnswer(questionId, option) {
    if (!attemptId || !examStarted || submitting) return;
    const key = String(questionId);

    // Show the chosen answer immediately (optimistic UI).
    desiredAnswersRef.current[key] = option;
    setSelectedAnswers((previous) => ({ ...previous, [key]: option }));
    setFailedSaves((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

    flushQuestionSave(key);
  }

  function handleRetryFailedSaves() {
    Object.entries(failedSaves).forEach(([questionKey, entry]) => {
      if (entry?.option) {
        desiredAnswersRef.current[questionKey] = entry.option;
        flushQuestionSave(questionKey);
      }
    });
  }

  function handleConfirmSubmit() {
    if (!attemptId || !examStarted || hasUnsavedChanges) return;
    performSubmit({ auto: false });
  }

  const saveState = activeSaveCount > 0
    ? "saving"
    : failedQuestionIds.length > 0
      ? "error"
      : "saved";
  const firstFailedSave = failedQuestionIds.length
    ? failedSaves[failedQuestionIds[0]]
    : null;
  const currentQuestionKey =
    currentQuestionId !== null ? String(currentQuestionId) : null;
  const currentQuestionSaving = Boolean(
    currentQuestionKey && savingCountByQuestion[currentQuestionKey]
  );
  const currentQuestionFailed = currentQuestionKey
    ? failedSaves[currentQuestionKey]
    : null;
  const currentQuestionConfirmed =
    currentQuestionKey &&
    confirmedAnswers[currentQuestionKey] === selectedAnswers[currentQuestionKey] &&
    Boolean(confirmedAnswers[currentQuestionKey]);

  return (
    <section>
      <div className="exam-topbar">
        <div>
          <h2 className="exam-topbar-title">
            {exam?.exam_name || `Examination ${exam?.exam_id}`}
          </h2>
          <p className="exam-topbar-meta">
            #{exam?.exam_id ?? "—"} · {formatDate(exam?.exam_date)} ·{" "}
            {formatTime(exam?.start_time)} – {formatTime(exam?.end_time)}
            {attemptId ? ` · Attempt ${attemptId}` : ""}
          </p>
        </div>

        {examStarted && (
          <div className="exam-topbar-right">
            {remainingSeconds !== null && (
              <div
                className={`exam-timer${
                  remainingSeconds <= 300 ? " exam-timer--urgent" : ""
                }`}
                role="timer"
                aria-label={`Time remaining ${formatRemaining(remainingSeconds)}`}
              >
                <Icon name="clock" size={16} />
                {formatRemaining(remainingSeconds)}
              </div>
            )}
            <span
              className={`save-indicator save-indicator--${saveState}`}
              role="status"
              aria-live="polite"
            >
              <Icon
                name={saveState === "error" ? "seal" : saveState === "saving" ? "clock" : "check"}
                size={14}
                weight="bold"
              />
              {saveState === "saving"
                ? "Saving..."
                : saveState === "error"
                  ? "Save failed"
                  : "Saved"}
            </span>
            <button
              type="button"
              className="primary-button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting || hasUnsavedChanges}
            >
              {submitting ? "Submitting..." : "Submit exam"}
            </button>
          </div>
        )}
      </div>

      {!examStarted && !examResult && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Examination readiness</h3>
            <span className="sheet-meta">ONLINE · TIMED</span>
          </div>
          <div className="sheet-body">
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
            {message && <InlineAlert tone="success">{message}</InlineAlert>}
            <p>
              Start your registered online examination when you are ready.
              Answers are saved as you select them, and the server submits any
              unfinished attempt when the examination window ends.
            </p>
            <div className="button-row">
              <button
                type="button"
                className="primary-button"
                onClick={handleStartExam}
                disabled={loadingExam}
              >
                <Icon name="arrowRight" size={16} />
                {loadingExam ? "Starting examination..." : "Start examination"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={onBack}
              >
                <Icon name="arrowLeft" size={15} />
                Back to My Examinations
              </button>
            </div>
          </div>
        </div>
      )}

      {examStarted && (
        <>
          {firstFailedSave && (
            <InlineAlert
              tone="error"
              action={
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={handleRetryFailedSaves}
                >
                  Retry save
                </button>
              }
            >
              {firstFailedSave.error}
              {failedQuestionIds.length > 1
                ? ` (${failedQuestionIds.length} unsaved answers)`
                : ""}
            </InlineAlert>
          )}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {message && <InlineAlert tone="success">{message}</InlineAlert>}

          <div className="exam-workspace">
            <div className="ledger-sheet">
              <div className="sheet-body">
                <div className="question-meta">
                  <span>
                    Question {currentIndex + 1} of {questions.length}
                    {currentQuestion?.marks !== undefined
                      ? ` · ${currentQuestion.marks} marks`
                      : ""}
                  </span>
                  <span>
                    {answeredCount} answered · {markedCount} marked
                    {currentQuestionSaving
                      ? " · Saving..."
                      : currentQuestionFailed
                        ? " · Not saved"
                        : currentQuestionConfirmed
                          ? " · Saved"
                          : ""}
                  </span>
                </div>

                <fieldset className="question-options">
                  <legend>{currentQuestion?.question_text}</legend>
                  {[
                    ["A", currentQuestion?.option_a],
                    ["B", currentQuestion?.option_b],
                    ["C", currentQuestion?.option_c],
                    ["D", currentQuestion?.option_d],
                  ]
                    .filter(([, value]) => value !== null && value !== undefined)
                    .map(([option, value]) => {
                      const isSelected =
                        selectedAnswers[currentQuestionKey] === option;
                      return (
                        <label
                          key={option}
                          className={`option-card${isSelected ? " selected" : ""}`}
                        >
                          <input
                            type="radio"
                            name={`student-question-${currentQuestionId}`}
                            value={option}
                            checked={isSelected}
                            disabled={submitting}
                            onChange={() =>
                              handleSelectAnswer(currentQuestionId, option)
                            }
                          />
                          <span className="option-key">{option}</span>
                          <span>{value}</span>
                        </label>
                      );
                    })}
                </fieldset>

                <div className="exam-controls">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    disabled={currentIndex === 0}
                  >
                    <Icon name="arrowLeft" size={15} />
                    Previous
                  </button>

                  <div className="toolbar-group">
                    <button
                      type="button"
                      className={marked[currentQuestionId] ? "primary-button" : "secondary-button"}
                      onClick={() =>
                        setMarked((previous) => ({
                          ...previous,
                          [currentQuestionId]: !previous[currentQuestionId],
                        }))
                      }
                      aria-pressed={Boolean(marked[currentQuestionId])}
                    >
                      <Icon name="book" size={15} />
                      {marked[currentQuestionId] ? "Marked for review" : "Mark for review"}
                    </button>
                    <button
                      type="button"
                      className="palette-toggle secondary-button"
                      onClick={() => setPaletteOpen((open) => !open)}
                      aria-expanded={paletteOpen}
                    >
                      <Icon name="grid" size={15} />
                      Questions ({answeredCount}/{questions.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    className="primary-button"
                    onClick={() =>
                      setCurrentIndex((i) =>
                        Math.min(questions.length - 1, i + 1)
                      )
                    }
                    disabled={currentIndex >= questions.length - 1}
                  >
                    Next
                    <Icon name="arrowRight" size={15} />
                  </button>
                </div>
              </div>
            </div>

            <aside
              className={`ledger-sheet exam-palette-sheet${paletteOpen ? " open" : ""}`}
              aria-label="Question palette"
            >
              <div className="sheet-header">
                <h3>Question palette</h3>
                <span className="sheet-meta">
                  {answeredCount}/{questions.length}
                </span>
              </div>
              <div className="sheet-body">
                <div className="palette-grid">
                  {questions.map((question, index) => {
                    const qid = String(question.question_id ?? question.id);
                    const isAnswered = Boolean(selectedAnswers[qid]);
                    const isMarked = Boolean(marked[qid]);
                    const classes = [
                      "palette-cell",
                      isAnswered ? "answered" : "",
                      isMarked ? "marked" : "",
                      index === currentIndex ? "current" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <button
                        key={qid}
                        type="button"
                        className={classes}
                        onClick={() => {
                          setCurrentIndex(index);
                          setPaletteOpen(false);
                        }}
                        aria-label={`Question ${index + 1}, ${
                          isMarked ? "marked for review, " : ""
                        }${isAnswered ? "answered" : "unanswered"}`}
                        aria-current={index === currentIndex ? "step" : undefined}
                      >
                        {index + 1}
                        {isMarked && (
                          <span className="palette-cell-mark" aria-hidden="true">
                            M
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="legend-list" aria-label="Palette legend">
                  <span className="legend-item">
                    <span className="legend-mark legend-mark--current" aria-hidden="true" />
                    Current
                  </span>
                  <span className="legend-item">
                    <span className="legend-mark legend-mark--assigned" aria-hidden="true" />
                    Answered
                  </span>
                  <span className="legend-item">
                    <span className="legend-mark legend-mark--warning" aria-hidden="true" />
                    Marked (M)
                  </span>
                  <span className="legend-item">
                    <span className="legend-mark" aria-hidden="true" />
                    Unanswered
                  </span>
                </div>

                <StatusBadge tone="neutral" icon="clock">
                  Server-enforced timer
                </StatusBadge>
                <p className="progress-caption">
                  Answers save automatically. Submitting is final and cannot be
                  undone.
                </p>
              </div>
            </aside>
          </div>
        </>
      )}

      {examResult && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Examination result</h3>
            <StatusBadge tone="success" icon="check">
              {examResult.status || "SUBMITTED"}
            </StatusBadge>
          </div>
          <div className="sheet-body">
            {message && <InlineAlert tone="success">{message}</InlineAlert>}
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
            <div className="stats-grid">
              <StatCard
                title="Score"
                value={examResult.score ?? "—"}
                description="Marks obtained"
              />
              <StatCard
                title="Total marks"
                value={examResult.total_marks ?? "—"}
                description="Maximum marks"
              />
              <StatCard
                title="Percentage"
                value={
                  examResult.percentage == null
                    ? "—"
                    : `${examResult.percentage}%`
                }
                description="Result percentage"
              />
            </div>
            <button
              type="button"
              className="primary-button"
              onClick={onBack}
            >
              <Icon name="arrowLeft" size={15} />
              Back to My Examinations
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Submit examination?"
        message={`You have answered ${answeredCount} of ${questions.length} questions${
          markedCount ? ` and marked ${markedCount} for review` : ""
        }. Submission is final and you will not be able to change your answers.`}
        confirmLabel="Submit examination"
        tone="primary"
        busy={submitting}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
