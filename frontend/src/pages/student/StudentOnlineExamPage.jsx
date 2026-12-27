import { useEffect, useMemo, useState } from "react";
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

function parseClockTime(value) {
  if (value === null || value === undefined || value === "") return null;
  // Backend returns seconds from midnight as a number (e.g. 86340.0).
  const numeric = Number(value);
  if (Number.isFinite(numeric) && String(value).trim() !== "") {
    const total = Math.max(0, Math.min(86400, Math.floor(numeric)));
    return {
      hours: Math.floor(total / 3600),
      minutes: Math.floor((total % 3600) / 60),
      seconds: total % 60,
    };
  }
  const match = String(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const [, h, m, s] = match;
  return { hours: Number(h), minutes: Number(m), seconds: Number(s || 0) };
}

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
  const [marked, setMarked] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingQuestionId, setSavingQuestionId] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [examStarted, setExamStarted] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const examId = Number(exam?.exam_id);
  const currentQuestion = questions[currentIndex];
  const currentQuestionId =
    currentQuestion?.question_id ?? currentQuestion?.id ?? null;

  const answeredCount = useMemo(
    () => questions.filter((q) => selectedAnswers[q.question_id ?? q.id]).length,
    [questions, selectedAnswers]
  );
  const markedCount = Object.values(marked).filter(Boolean).length;

  // Display-only countdown; submission authority stays with the backend.
  useEffect(() => {
    if (!examStarted) return undefined;
    const end = parseClockTime(exam?.end_time);
    if (!end) return undefined;

    function update() {
      const now = new Date();
      const endToday = new Date(now);
      endToday.setHours(end.hours, end.minutes, end.seconds, 0);
      if (endToday <= now) endToday.setDate(endToday.getDate() + 1);
      setRemainingSeconds(Math.floor((endToday - now) / 1000));
    }

    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [examStarted, exam?.end_time]);

  async function handleStartExam() {
    if (!Number.isInteger(examId) || examId <= 0) {
      setError("A valid examination ID was not provided.");
      return;
    }

    setLoadingExam(true);
    setError("");
    setSaveError("");
    setMessage("");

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

      setAttemptId(newAttemptId);
      setQuestions(questionList);
      setSelectedAnswers(savedAnswers);
      setCurrentIndex(0);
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

  async function handleSelectAnswer(questionId, option) {
    if (!attemptId || !examStarted || submitting) return;

    setSavingQuestionId(questionId);
    setSaveError("");

    try {
      await saveExamAnswer(attemptId, questionId, option);
      setSelectedAnswers((previous) => ({ ...previous, [questionId]: option }));
    } catch (saveError) {
      console.error("Student answer save error:", saveError);
      setSaveError(
        saveError.message ||
          `Unable to save your answer to question ${questionId}. Try again.`
      );
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleConfirmSubmit() {
    if (!attemptId || !examStarted || savingQuestionId !== null) return;
    setConfirmOpen(false);
    setSubmitting(true);
    setError("");

    try {
      const result = await submitExamAttempt(attemptId);
      setExamResult(result);
      setExamStarted(false);
      setMessage(result.message || "Examination submitted successfully.");
    } catch (submitError) {
      console.error("Student examination submission error:", submitError);
      setError(submitError.message || "Unable to submit the examination.");
    } finally {
      setSubmitting(false);
    }
  }

  const saveState = savingQuestionId !== null
    ? "saving"
    : saveError
      ? "error"
      : "saved";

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
                  ? "Connection lost"
                  : "Saved"}
            </span>
            <button
              type="button"
              className="primary-button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting || savingQuestionId !== null}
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
          {saveError && (
            <InlineAlert
              tone="error"
              action={
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => {
                    setSaveError("");
                    if (currentQuestionId) {
                      handleSelectAnswer(
                        currentQuestionId,
                        selectedAnswers[currentQuestionId]
                      );
                    }
                  }}
                >
                  Retry save
                </button>
              }
            >
              {saveError}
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
                        selectedAnswers[currentQuestionId] === option;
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
                            disabled={
                              savingQuestionId === currentQuestionId || submitting
                            }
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
                    const qid = question.question_id ?? question.id;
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
