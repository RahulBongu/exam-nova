import { useState } from "react";
import { getStudentExamQuestions, startExamAttempt, saveExamAnswer, submitExamAttempt } from "../../api";
import { getList, formatTime, formatDate, getStudentName, getExamName, getRecordId, getExamId, getExamMode } from "../../lib/utils";
import { StatCard } from "../../components/common";

export function OnlineExamPage({ exams, students, registrations }) {
  const onlineExams = exams.filter(
    (exam) => getExamMode(exam) === "ONLINE"
  );

  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [examStarted, setExamStarted] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [savingQuestionId, setSavingQuestionId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [examResult, setExamResult] = useState(null);

  const selectedExam = onlineExams.find(
    (exam) => Number(getExamId(exam)) === Number(selectedExamId)
  );

  const registeredStudents = registrations
    .filter(
      (registration) =>
        Number(registration.exam_id) === Number(selectedExamId)
    )
    .map((registration) =>
      students.find(
        (student) =>
          Number(getRecordId(student)) === Number(registration.student_id)
      )
    )
    .filter(Boolean);

  function resetAttempt() {
    setAttemptId(null);
    setQuestions([]);
    setSelectedAnswers({});
    setExamStarted(false);
    setExamResult(null);
    setMessage("");
    setError("");
  }

  async function handleStartExam() {
    if (!selectedExamId || !selectedStudentId) {
      setError("Please select an examination and a registered student.");
      return;
    }

    setLoadingExam(true);
    setError("");
    setMessage("");
    setExamResult(null);

    try {
      const attemptResponse = await startExamAttempt(
        Number(selectedExamId)
      );

      const newAttemptId =
        attemptResponse?.attempt_id ??
        attemptResponse?.attempt?.attempt_id ??
        attemptResponse?.data?.attempt_id;

      if (!newAttemptId) {
        throw new Error(
          attemptResponse?.message ||
            "The backend did not return an attempt ID."
        );
      }

      const questionsResponse = await getStudentExamQuestions(
        Number(selectedExamId)
      );
      
      const questionList = getList(questionsResponse, [
        "questions",
        "data",
      ]);

      if (questionList.length === 0) {
        throw new Error("No questions are available for this examination.");
      }

      setAttemptId(newAttemptId);
      setQuestions(questionList);
      setSelectedAnswers({});
      setExamStarted(true);

      setMessage(
        attemptResponse?.message ??
          "Examination started. Your answers will be saved as you select them."
      );
    } catch (err) {
      console.error("Start online exam error:", err);
      setError(err.message || "Unable to start the examination.");
    } finally {
      setLoadingExam(false);
    }
  }

  async function handleSelectAnswer(questionId, selectedOption) {
    if (!attemptId || !examStarted) return;

    setSavingQuestionId(questionId);
    setError("");

    try {
      await saveExamAnswer(
        Number(attemptId),
        Number(questionId),
        selectedOption
      );

      setSelectedAnswers((previous) => ({
        ...previous,
        [questionId]: selectedOption,
      }));

      setMessage(`Answer saved for Question ${questionId}.`);
    } catch (err) {
      console.error("Save answer error:", err);
      setError(
        err.message ||
          `Unable to save the answer for Question ${questionId}.`
      );
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleSubmitExam() {
    if (!attemptId || !examStarted) return;

    const confirmed = window.confirm(
      "Are you sure you want to submit this examination? You cannot change your answers after submission."
    );

    if (!confirmed) return;

    setSubmitting(true);
    setError("");

    try {
      const result = await submitExamAttempt(Number(attemptId));

      setExamResult(result);
      setExamStarted(false);
      setMessage(result.message ?? "Examination submitted successfully.");
    } catch (err) {
      console.error("Submit exam error:", err);
      setError(err.message || "Unable to submit the examination.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <div className="table-container">
        <h2>Online Examination</h2>
        <p>
          Select an online examination and a registered student to begin the
          examination.
        </p>

        <div style={{ marginTop: "20px", marginBottom: "16px" }}>
          <label
            htmlFor="online-exam-select"
            style={{
              display: "block",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Select Online Examination
          </label>

          <select
            id="online-exam-select"
            value={selectedExamId}
            disabled={examStarted || loadingExam}
            onChange={(event) => {
              setSelectedExamId(event.target.value);
              setSelectedStudentId("");
              resetAttempt();
            }}
            style={{
              padding: "10px",
              minWidth: "250px",
              maxWidth: "100%",
              borderRadius: "6px",
              border: "1px solid var(--rule-strong)",
            }}
          >
            <option value="">Choose an online examination</option>
            {onlineExams.map((exam) => (
              <option key={getExamId(exam)} value={getExamId(exam)}>
                {getExamName(exam)} (ID: {getExamId(exam)})
              </option>
            ))}
          </select>
        </div>

        {onlineExams.length === 0 && (
          <p>No online examinations are currently available.</p>
        )}

        {selectedExam && (
          <div style={{ marginBottom: "16px" }}>
            <p>
              <strong>Examination:</strong> {getExamName(selectedExam)}
            </p>
            <p>
              <strong>Exam Date:</strong>{" "}
              {formatDate(selectedExam.exam_date ?? selectedExam.date)}
            </p>
            <p>
              <strong>Time:</strong> {formatTime(selectedExam.start_time)} –{" "}
              {formatTime(selectedExam.end_time)}
            </p>
          </div>
        )}

        <div style={{ marginTop: "20px", marginBottom: "16px" }}>
          <label
            htmlFor="online-student-select"
            style={{
              display: "block",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Select Registered Student
          </label>

          <select
            id="online-student-select"
            value={selectedStudentId}
            disabled={!selectedExamId || examStarted || loadingExam}
            onChange={(event) => {
              setSelectedStudentId(event.target.value);
              resetAttempt();
            }}
            style={{
              padding: "10px",
              minWidth: "250px",
              maxWidth: "100%",
              borderRadius: "6px",
              border: "1px solid var(--rule-strong)",
            }}
          >
            <option value="">Choose a student</option>
            {registeredStudents.map((student) => (
              <option
                key={getRecordId(student)}
                value={getRecordId(student)}
              >
                {getStudentName(student) ?? `Student ${getRecordId(student)}`}
                {" "} (ID: {getRecordId(student)})
              </option>
            ))}
          </select>
        </div>

        {selectedExamId && registeredStudents.length === 0 && (
          <p>No registered students found for this examination.</p>
        )}

        {!examStarted && !examResult && (
          <button
            type="button"
            className="primary-button"
            onClick={handleStartExam}
            disabled={
              loadingExam ||
              !selectedExamId ||
              !selectedStudentId ||
              registeredStudents.length === 0
            }
          >
            {loadingExam ? "Starting Examination..." : "Start Examination"}
          </button>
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
        <div className="table-container" style={{ marginTop: "24px" }}>
          <h2>Examination Questions</h2>

          <p>
            <strong>Attempt ID:</strong> {attemptId}
          </p>

          <p>
            <strong>Questions:</strong> {questions.length}
          </p>

          {questions.map((question, index) => {
            const questionId = question.question_id ?? question.id;

            const options = [
              ["A", question.option_a],
              ["B", question.option_b],
              ["C", question.option_c],
              ["D", question.option_d],
            ].filter(([, value]) => value !== null && value !== undefined);

            return (
              <div
                key={questionId}
                style={{
                  border: "1px solid var(--rule)",
                  borderRadius: "10px",
                  padding: "18px",
                  marginTop: "18px",
                }}
              >
                <h3>
                  Question {index + 1}
                  {question.marks !== undefined && (
                    <span style={{ fontSize: "14px", marginLeft: "10px" }}>
                      ({question.marks} marks)
                    </span>
                  )}
                </h3>

                <p style={{ marginTop: "12px" }}>
                  {question.question_text}
                </p>

                <div style={{ marginTop: "14px" }}>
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
                        name={`question-${questionId}`}
                        value={option}
                        checked={selectedAnswers[questionId] === option}
                        disabled={
                          savingQuestionId === questionId || submitting
                        }
                        onChange={() =>
                          handleSelectAnswer(questionId, option)
                        }
                      />

                      <span>
                        <strong>{option}.</strong> {value}
                      </span>
                    </label>
                  ))}
                </div>

                {savingQuestionId === questionId && (
                  <small role="status">Saving answer...</small>
                )}

                {selectedAnswers[questionId] && (
                  <small
                    style={{
                      display: "block",
                      color: "var(--accent)",
                      marginTop: "8px",
                    }}
                  >
                    Answer {selectedAnswers[questionId]} saved
                  </small>
                )}
              </div>
            );
          })}

          <div style={{ marginTop: "24px" }}>
            <p>
              <strong>Answered:</strong>{" "}
              {Object.keys(selectedAnswers).length} / {questions.length}
            </p>

            <button
              type="button"
              className="primary-button"
              onClick={handleSubmitExam}
              disabled={
                submitting ||
                savingQuestionId !== null
              }
            >
              {submitting ? "Submitting..." : "Submit Examination"}
            </button>
          </div>
        </div>
      )}

      {examResult && (
        <div className="table-container" style={{ marginTop: "24px" }}>
          <h2>Examination Result</h2>

          <p style={{ color: "var(--accent)" }}>
            Your examination has been submitted successfully.
          </p>

          <div className="stats-grid" style={{ marginTop: "20px" }}>
            <StatCard
              title="Score"
              value={examResult.score ?? "—"}
              icon="🏆"
              description="Marks obtained"
            />
            <StatCard
              title="Total Marks"
              value={examResult.total_marks ?? "—"}
              icon="📝"
              description="Maximum marks"
            />
            <StatCard
              title="Attempt ID"
              value={attemptId ?? "—"}
              icon="📋"
              description="Examination attempt"
            />
          </div>

          <p style={{ marginTop: "18px" }}>
            <strong>Status:</strong>{" "}
            {examResult.status ?? "SUBMITTED"}
          </p>

          <p style={{ color: "var(--warning-text)", marginTop: "12px" }}>
            This attempt has been submitted. It cannot be edited or submitted
            again.
          </p>
        </div>
      )}
    </section>
  );
}
