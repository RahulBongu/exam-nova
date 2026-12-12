import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Clock,
  Eraser,
  GraduationCap,
  PaperPlaneTilt,
} from "@phosphor-icons/react";
import {
  clearExamAnswer,
  getStudentExamAttempt,
  getStudentExamQuestions,
  saveExamAnswer,
  startExamAttempt,
  submitExamAttempt,
} from "../../api";
import { Alert, Badge, ConfirmModal, StatCard } from "../../components/ui/UiKit";
import { formatCountdown, formatDate, formatTime, getList } from "../../utils/format";

export default function StudentOnlineExamPage({ exam, currentUser, onBack }) {
  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const [loadingExam, setLoadingExam] = useState(false);
  const [savingQuestionId, setSavingQuestionId] = useState(null);
  const [saveLabel, setSaveLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [examStarted, setExamStarted] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!examStarted || remainingSeconds === null) return;
    if (remainingSeconds <= 0) return;

    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [examStarted, remainingSeconds]);

  async function handleStartExam() {
    const examId = Number(exam?.exam_id);
    if (!Number.isInteger(examId) || examId <= 0) {
      setError("Invalid examination ID.");
      return;
    }

    setLoadingExam(true);
    setError("");
    try {
      const attemptRes = await startExamAttempt(examId);
      const newAttemptId = attemptRes?.attempt_id;
      if (!newAttemptId) {
        throw new Error("Server did not return an attempt ID.");
      }

      const [attemptDetails, questionsRes] = await Promise.all([
        getStudentExamAttempt(newAttemptId),
        getStudentExamQuestions(examId),
      ]);

      const questionList = getList(questionsRes, ["questions", "data"]);
      if (questionList.length === 0) {
        throw new Error("No questions are available for this examination.");
      }

      setAttemptId(newAttemptId);
      setQuestions(questionList);
      setSelectedAnswers(attemptDetails?.saved_answers || {});
      setRemainingSeconds(
        attemptDetails?.remaining_seconds ?? attemptRes?.remaining_seconds ?? null
      );
      setCurrentIndex(0);
      setExamStarted(true);
      setSaveLabel(
        Object.keys(attemptDetails?.saved_answers || {}).length > 0
          ? "Restored saved progress"
          : "Ready"
      );
    } catch (err) {
      setError(err.message || "Unable to start examination.");
    } finally {
      setLoadingExam(false);
    }
  }

  async function handleSelectAnswer(questionId, option) {
    if (!attemptId || !examStarted || submitting) return;
    setSavingQuestionId(questionId);
    setError("");
    setSaveLabel("Saving...");

    try {
      await saveExamAnswer(attemptId, questionId, option);
      setSelectedAnswers((prev) => ({ ...prev, [String(questionId)]: option }));
      setSaveLabel("Saved");
    } catch (err) {
      setError(err.message || "Unable to save answer.");
      setSaveLabel("");
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleClearAnswer(questionId) {
    if (!attemptId || !examStarted || submitting) return;
    if (!selectedAnswers[String(questionId)]) return;

    setSavingQuestionId(questionId);
    setError("");
    setSaveLabel("Clearing...");
    try {
      await clearExamAnswer(attemptId, questionId);
      setSelectedAnswers((prev) => {
        const next = { ...prev };
        delete next[String(questionId)];
        return next;
      });
      setSaveLabel("Cleared");
    } catch (err) {
      setError(err.message || "Unable to clear answer.");
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleSubmitExam() {
    if (!attemptId || !examStarted || savingQuestionId !== null) return;
    setConfirmOpen(false);
    setSubmitting(true);
    setError("");
    try {
      const result = await submitExamAttempt(attemptId);
      setExamResult(result);
      setExamStarted(false);
    } catch (err) {
      setError(err.message || "Unable to submit examination.");
    } finally {
      setSubmitting(false);
    }
  }

  const activeQuestion = questions[currentIndex];
  const answeredCount = Object.keys(selectedAnswers).length;
  const remainingQuestions = Math.max(0, questions.length - answeredCount);
  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const urgentTimer = remainingSeconds !== null && remainingSeconds <= 300;

  // Pre-start briefing or post-submit view
  if (!examStarted) {
    return (
      <section>
        <div style={{ marginBottom: "16px" }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            <ArrowLeft size={15} /> Back to My Examinations
          </button>
        </div>

        {!examResult ? (
          <div className="surface-card" style={{ maxWidth: "720px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap" }}>
              <div>
                <Badge tone="accent">Online Examination</Badge>
                <h1 style={{ margin: "10px 0 6px", fontSize: "22px" }}>
                  {exam?.exam_name || `Examination ${exam?.exam_id}`}
                </h1>
                <p style={{ margin: 0, color: "var(--ink-secondary)" }}>
                  {exam?.subject || "General Assessment"} ·{" "}
                  <span className="mono">{formatDate(exam?.exam_date)}</span> ·{" "}
                  <span className="mono">
                    {formatTime(exam?.start_time)} – {formatTime(exam?.end_time)}
                  </span>
                </p>
              </div>
            </div>

            {error && (
              <div style={{ marginTop: "16px" }}>
                <Alert tone="danger">{error}</Alert>
              </div>
            )}

            <div
              style={{
                marginTop: "20px",
                padding: "16px",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
                borderRadius: "var(--radius-md)",
                fontSize: "13.5px",
                color: "var(--ink-secondary)",
                display: "grid",
                gap: "8px",
              }}
            >
              <strong>Examination Guidelines</strong>
              <span>• Answers are saved automatically to the server when selected.</span>
              <span>• You may navigate freely between questions or resume an active attempt.</span>
              <span>• Attempts still open at the scheduled end time are automatically submitted.</span>
            </div>

            <div style={{ marginTop: "20px", display: "flex", gap: "10px" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleStartExam}
                disabled={loadingExam}
              >
                {loadingExam ? "Preparing Workspace..." : "Begin / Resume Examination"}
              </button>
            </div>
          </div>
        ) : (
          <div className="surface-card" style={{ maxWidth: "720px" }}>
            <Alert tone="success">
              Your examination has been submitted and recorded.
            </Alert>
            <h2 style={{ margin: "0 0 16px" }}>Submission Summary</h2>
            <div className="three-col-grid" style={{ marginBottom: "20px" }}>
              <StatCard title="Score" value={examResult.score ?? "—"} />
              <StatCard title="Total Marks" value={examResult.total_marks ?? "—"} />
              <StatCard
                title="Percentage"
                value={
                  examResult.percentage !== undefined ? `${examResult.percentage}%` : "—"
                }
              />
            </div>
            <button type="button" className="btn btn-primary" onClick={onBack}>
              Return to My Examinations
            </button>
          </div>
        )}
      </section>
    );
  }

  const activeQid = activeQuestion?.question_id ?? activeQuestion?.id;
  const activeSelection = selectedAnswers[String(activeQid)] || "";
  const options = activeQuestion
    ? [
        ["A", activeQuestion.option_a],
        ["B", activeQuestion.option_b],
        ["C", activeQuestion.option_c],
        ["D", activeQuestion.option_d],
      ].filter(([, text]) => text !== null && text !== undefined)
    : [];

  return (
    <div className="exam-workbench">
      <header className="exam-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div className="rail-logo" style={{ width: "34px", height: "34px" }}>
            <GraduationCap size={18} weight="bold" />
          </div>
          <div>
            <strong style={{ display: "block", fontSize: "14.5px" }}>
              {exam?.exam_name}
            </strong>
            <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
              {exam?.subject || "Online Assessment"} · Attempt{" "}
              <span className="mono">#{attemptId}</span>
            </span>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <span className="badge badge-neutral">
            {currentUser?.username || "Student"}
          </span>

          {remainingSeconds !== null && (
            <div className={`exam-timer-pill ${urgentTimer ? "urgent" : ""}`}>
              <Clock size={16} weight="bold" />
              <span>{formatCountdown(remainingSeconds)} remaining</span>
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting || savingQuestionId !== null}
          >
            <PaperPlaneTilt size={15} weight="bold" />
            {submitting ? "Submitting..." : "Submit Examination"}
          </button>
        </div>
      </header>

      <div className="exam-split">
        <div className="surface-card">
          {error && <Alert tone="danger">{error}</Alert>}

          {activeQuestion && (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginBottom: "16px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: "14px" }}>
                    Question {currentIndex + 1} of {questions.length}
                  </span>
                  <Badge tone="neutral">{activeQuestion.marks ?? 1} Marks</Badge>
                </div>

                {saveLabel && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "12.5px",
                      color:
                        saveLabel === "Saved"
                          ? "var(--success-text)"
                          : "var(--ink-muted)",
                      fontWeight: 500,
                    }}
                  >
                    <CheckCircle size={15} weight="fill" />
                    {saveLabel}
                  </span>
                )}
              </div>

              <p
                style={{
                  fontSize: "16px",
                  lineHeight: 1.6,
                  color: "var(--ink-primary)",
                  margin: "0 0 20px",
                  fontWeight: 500,
                }}
              >
                {activeQuestion.question_text}
              </p>

              <div style={{ display: "grid", gap: "10px" }}>
                {options.map(([letter, text]) => {
                  const isSelected = activeSelection === letter;
                  return (
                    <button
                      key={letter}
                      type="button"
                      className={`option-card ${isSelected ? "selected" : ""}`}
                      disabled={savingQuestionId === activeQid || submitting}
                      onClick={() => handleSelectAnswer(activeQid, letter)}
                    >
                      <span className="option-letter">{letter}</span>
                      <span style={{ fontSize: "14.5px", flex: 1 }}>{text}</span>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginTop: "24px",
                  paddingTop: "18px",
                  borderTop: "1px solid var(--border-hairline)",
                }}
              >
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={currentIndex <= 0}
                  onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
                >
                  <ArrowLeft size={15} /> Previous
                </button>

                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={!activeSelection || savingQuestionId === activeQid}
                    onClick={() => handleClearAnswer(activeQid)}
                  >
                    <Eraser size={15} /> Clear Answer
                  </button>

                  {currentIndex < questions.length - 1 ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        setCurrentIndex((idx) => Math.min(questions.length - 1, idx + 1))
                      }
                    >
                      Next <ArrowRight size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setConfirmOpen(true)}
                      disabled={submitting || savingQuestionId !== null}
                    >
                      Review & Submit
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <aside className="surface-card" style={{ position: "sticky", top: "88px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <h3 style={{ margin: 0, fontSize: "15.5px" }}>Question Navigator</h3>
            <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
              {questions.length} Total
            </span>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginTop: "12px",
              marginBottom: "6px",
              fontSize: "12.5px",
            }}
          >
            <strong className="mono">{answeredCount} Answered</strong>
            <span className="mono" style={{ color: "var(--ink-muted)" }}>
              {remainingQuestions} Remaining
            </span>
          </div>

          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>

          <div className="nav-palette-grid">
            {questions.map((q, idx) => {
              const qid = q.question_id ?? q.id;
              const isAnswered = Boolean(selectedAnswers[String(qid)]);
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={qid}
                  type="button"
                  className={`palette-btn ${isAnswered ? "answered" : ""} ${
                    isCurrent ? "current" : ""
                  }`}
                  onClick={() => setCurrentIndex(idx)}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "12px",
              fontSize: "12px",
              color: "var(--ink-secondary)",
              paddingTop: "12px",
              borderTop: "1px solid var(--border-hairline)",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  background: "var(--accent-primary)",
                }}
              />
              Answered
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  border: "2px solid var(--accent-primary)",
                }}
              />
              Current
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-hairline)",
                }}
              />
              Unanswered
            </span>
          </div>
        </aside>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="Submit Examination"
        message={`You have answered ${answeredCount} of ${questions.length} questions. Once submitted, your answers cannot be modified.`}
        confirmLabel="Submit Examination"
        busy={submitting}
        onConfirm={handleSubmitExam}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
