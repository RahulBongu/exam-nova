import { useState } from "react";
import { getStudentExamQuestions, startExamAttempt, getStudentExamAttempt, saveExamAnswer, submitExamAttempt } from "../../api";
import { getList, formatTime, formatDate } from "../../lib/utils";
import { StatCard } from "../../components/common";
import { Icon } from "../../components/icons";

export function StudentOnlineExamPage({ exam, onBack }) {
  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingQuestionId, setSavingQuestionId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [examStarted, setExamStarted] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleStartExam() {
    const examId = Number(exam?.exam_id);
    if (!Number.isInteger(examId) || examId <= 0) {
      setError("A valid examination ID was not provided.");
      return;
    }

    setLoadingExam(true);
    setError("");
    setMessage("");

    try {
      // The backend identifies the logged-in student from their session token.
      const attemptResponse = await startExamAttempt(examId);
      const newAttemptId = attemptResponse?.attempt_id;

      if (!newAttemptId) {
        throw new Error("The server did not return an examination attempt ID.");
      }

      // Load the attempt details so a student can continue an unfinished attempt.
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
      setExamStarted(true);
      setMessage(
        Object.keys(savedAnswers).length > 0
          ? "Your unfinished examination has been resumed. Your previously saved answers have been restored."
          : attemptResponse.message ||
            "Your examination is ready. Select an option for each question."
      );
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
    setError("");

    try {
      await saveExamAnswer(attemptId, questionId, option);
      setSelectedAnswers((previous) => ({
        ...previous,
        [questionId]: option,
      }));
      setMessage(`Your answer for Question ${questionId} has been saved.`);
    } catch (saveError) {
      console.error("Student answer save error:", saveError);
      setError(saveError.message || `Unable to save Question ${questionId}.`);
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleSubmitExam() {
    if (!attemptId || !examStarted || savingQuestionId !== null) return;

    const confirmed = window.confirm(
      "Are you sure you want to submit this examination? You will not be able to change your answers afterwards."
    );
    if (!confirmed) return;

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

  return (
    <section>
      <div className="table-container">
        <button
          type="button"
          className="secondary-button small-button"
          onClick={onBack}
          style={{ marginBottom: "16px" }}
        >
          <Icon name="arrowLeft" size={15} />
          Back to My Examinations
        </button>
        <h2>{exam?.exam_name || `Examination ${exam?.exam_id}`}</h2>
        <p><strong>Examination ID:</strong> {exam?.exam_id ?? "—"}</p>
        <p><strong>Date:</strong> {formatDate(exam?.exam_date)}</p>
        <p>
          <strong>Time:</strong> {formatTime(exam?.start_time)} – {formatTime(exam?.end_time)}
        </p>
        <p><strong>Mode:</strong> ONLINE</p>

        {!examStarted && !examResult && (
          <div style={{ marginTop: "18px" }}>
            <p>Start your registered online examination when you are ready.</p>
            <button
              type="button"
              className="primary-button"
              onClick={handleStartExam}
              disabled={loadingExam}
            >
              {loadingExam ? "Starting Examination..." : "Start Examination"}
            </button>
          </div>
        )}

        {message && (
          <p role="status" style={{ color: "var(--accent)", marginTop: "16px" }}>
            {message}
          </p>
        )}
        {error && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "16px" }}>
            {error}
          </p>
        )}
      </div>

      {examStarted && (
        <div className="table-container" style={{ marginTop: "20px" }}>
          <h2>Examination Questions</h2>
          <p><strong>Attempt ID:</strong> {attemptId}</p>
          <p><strong>Total Questions:</strong> {questions.length}</p>

          {questions.map((question, index) => {
            const questionId = question.question_id ?? question.id;
            const options = [
              ["A", question.option_a],
              ["B", question.option_b],
              ["C", question.option_c],
              ["D", question.option_d],
            ].filter(([, value]) => value !== null && value !== undefined);

            return (
              <article
                key={questionId}
                style={{
                  border: "1px solid var(--rule)",
                  borderRadius: "10px",
                  padding: "18px",
                  marginTop: "16px",
                }}
              >
                <h3>
                  Question {index + 1}
                  {question.marks !== undefined && ` (${question.marks} marks)`}
                </h3>
                <p style={{ marginTop: "10px" }}>{question.question_text}</p>
                <div style={{ marginTop: "12px" }}>
                  {options.map(([option, value]) => (
                    <label
                      key={option}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px",
                        marginBottom: "8px",
                        border: "1px solid var(--rule)",
                        borderRadius: "6px",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="radio"
                        name={`student-question-${questionId}`}
                        value={option}
                        checked={selectedAnswers[questionId] === option}
                        disabled={savingQuestionId === questionId || submitting}
                        onChange={() => handleSelectAnswer(questionId, option)}
                      />
                      <span><strong>{option}.</strong> {value}</span>
                    </label>
                  ))}
                </div>
                {savingQuestionId === questionId && (
                  <small role="status">Saving answer...</small>
                )}
                {selectedAnswers[questionId] && savingQuestionId !== questionId && (
                  <small style={{ display: "block", color: "var(--accent)" }}>
                    Answer {selectedAnswers[questionId]} saved
                  </small>
                )}
              </article>
            );
          })}

          <div style={{ marginTop: "22px" }}>
            <p>
              <strong>Answered:</strong> {Object.keys(selectedAnswers).length} / {questions.length}
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={handleSubmitExam}
              disabled={submitting || savingQuestionId !== null}
            >
              {submitting ? "Submitting..." : "Submit Examination"}
            </button>
          </div>
        </div>
      )}

      {examResult && (
        <div className="table-container" style={{ marginTop: "20px" }}>
          <h2>Examination Result</h2>
          <div className="stats-grid" style={{ marginTop: "16px" }}>
            <StatCard title="Score" value={examResult.score ?? "—"} icon="🏆" description="Marks obtained" />
            <StatCard title="Total Marks" value={examResult.total_marks ?? "—"} icon="📝" description="Maximum marks" />
            <StatCard title="Status" value={examResult.status ?? "SUBMITTED"} icon="📋" description="Attempt status" />
          </div>
          <button type="button" className="primary-button" onClick={onBack} style={{ marginTop: "16px" }}>
            Back to My Examinations
          </button>
        </div>
      )}
    </section>
  );
}
