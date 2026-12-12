import { useEffect, useState } from "react";
import {
  FileCode,
  PencilSimple,
  Plus,
  Question,
  Trash,
} from "@phosphor-icons/react";
import {
  bulkCreateQuestions,
  createQuestion,
  deleteQuestion,
  getExamQuestions,
  updateQuestion,
} from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  EmptyState,
  Modal,
  SkeletonRows,
  StatCard,
} from "../../components/ui/UiKit";
import { getExamId, getExamMode, getExamName, getList } from "../../utils/format";

const EMPTY_FORM = {
  question_text: "",
  option_a: "",
  option_b: "",
  option_c: "",
  option_d: "",
  correct_option: "A",
  marks: "1",
};

export default function QuestionBankPage({ exams, onRefresh, onToast }) {
  const onlineExams = exams.filter((e) => getExamMode(e) === "ONLINE");
  const [selectedExamId, setSelectedExamId] = useState("");
  const activeExamId =
    selectedExamId || (onlineExams[0] ? String(getExamId(onlineExams[0])) : "");

  const [questions, setQuestions] = useState([]);
  const [totalMarks, setTotalMarks] = useState(0);
  const [loadedExamId, setLoadedExamId] = useState("");
  const [error, setError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkJson, setBulkJson] = useState(
    JSON.stringify(
      [
        {
          question_text: "What is the worst-case time complexity of binary search?",
          option_a: "O(n)",
          option_b: "O(log n)",
          option_c: "O(n log n)",
          option_d: "O(1)",
          correct_option: "B",
          marks: 2,
        },
      ],
      null,
      2
    )
  );

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loading = Boolean(activeExamId) && loadedExamId !== activeExamId;

  async function refreshQuestions(examId) {
    if (!examId) return;
    setError("");
    try {
      const res = await getExamQuestions(Number(examId));
      const list = getList(res, ["questions", "data"]);
      setQuestions(list);
      setTotalMarks(
        res?.total_marks ??
          list.reduce((acc, q) => acc + Number(q.marks || 0), 0)
      );
    } catch (err) {
      setError(err.message || "Unable to load exam questions.");
    } finally {
      setLoadedExamId(examId);
    }
  }

  useEffect(() => {
    if (!activeExamId) return;
    let cancelled = false;
    getExamQuestions(Number(activeExamId))
      .then((res) => {
        if (!cancelled) {
          const list = getList(res, ["questions", "data"]);
          setQuestions(list);
          setTotalMarks(
            res?.total_marks ??
              list.reduce((acc, q) => acc + Number(q.marks || 0), 0)
          );
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load exam questions.");
      })
      .finally(() => {
        if (!cancelled) setLoadedExamId(activeExamId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeExamId]);

  function openCreate() {
    setEditingQuestion(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setFormOpen(true);
  }

  function openEdit(question) {
    setEditingQuestion(question);
    setForm({
      question_text: question.question_text || "",
      option_a: question.option_a || "",
      option_b: question.option_b || "",
      option_c: question.option_c || "",
      option_d: question.option_d || "",
      correct_option: question.correct_option || "A",
      marks: String(question.marks ?? "1"),
    });
    setFormError("");
    setFormOpen(true);
  }

  async function handleSaveQuestion(event) {
    event.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const payload = {
        ...form,
        marks: Number(form.marks) || 1,
      };
      if (editingQuestion) {
        await updateQuestion(editingQuestion.question_id, payload);
        onToast?.("Question updated.", "success");
      } else {
        await createQuestion({
          exam_id: Number(activeExamId),
          ...payload,
        });
        onToast?.("Question added to exam.", "success");
      }
      setFormOpen(false);
      await refreshQuestions(activeExamId);
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save question.");
    } finally {
      setSaving(false);
    }
  }

  async function handleBulkImport(event) {
    event.preventDefault();
    setFormError("");
    let parsed;
    try {
      parsed = JSON.parse(bulkJson);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Provide a non-empty JSON array of question objects.");
      }
    } catch (err) {
      setFormError(err.message || "Invalid JSON format.");
      return;
    }

    setSaving(true);
    try {
      const res = await bulkCreateQuestions(Number(activeExamId), parsed);
      setBulkOpen(false);
      onToast?.(res?.message || "Bulk questions imported.", "success");
      await refreshQuestions(activeExamId);
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to import questions.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteQuestion(deleteTarget.question_id);
      setDeleteTarget(null);
      onToast?.("Question deleted.", "success");
      await refreshQuestions(activeExamId);
      await onRefresh?.();
    } catch (err) {
      onToast?.(err.message || "Unable to delete question.", "error");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Online Question Bank</h1>
          <p>Author, edit, and import MCQ questions with answer keys and marks.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!activeExamId}
            onClick={() => {
              setFormError("");
              setBulkOpen(true);
            }}
          >
            <FileCode size={16} /> Bulk JSON Import
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeExamId}
            onClick={openCreate}
          >
            <Plus size={16} weight="bold" /> Add Question
          </button>
        </div>
      </div>

      <div className="surface-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "end", justifyContent: "space-between" }}>
          <div className="form-field" style={{ minWidth: "260px", flex: "1 1 280px", maxWidth: "420px" }}>
            <label htmlFor="qb-exam-select">Online Examination</label>
            <select
              id="qb-exam-select"
              className="select"
              value={activeExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {onlineExams.length === 0 && (
                <option value="">No online examinations scheduled</option>
              )}
              {onlineExams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.subject})
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <StatCard title="Questions" value={questions.length} />
            <StatCard title="Total Marks" value={totalMarks} />
          </div>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="surface-card">
        {loading ? (
          <SkeletonRows count={4} />
        ) : onlineExams.length === 0 ? (
          <EmptyState
            icon={<Question size={24} />}
            title="No online examinations scheduled"
            description="Schedule an ONLINE examination first to build its question bank."
          />
        ) : questions.length === 0 ? (
          <EmptyState
            icon={<Question size={24} />}
            title="No questions authored yet"
            description="Add MCQ questions manually or import a batch via Bulk JSON Import."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
                Add First Question
              </button>
            }
          />
        ) : (
          <div style={{ display: "grid", gap: "14px" }}>
            {questions.map((q, index) => (
              <div
                key={q.question_id}
                style={{
                  border: "1px solid var(--border-hairline)",
                  borderRadius: "var(--radius-md)",
                  padding: "16px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Badge tone="neutral">Q{index + 1}</Badge>
                    <Badge tone="accent">{q.marks} Marks</Badge>
                    <Badge tone="success">Key: {q.correct_option}</Badge>
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEdit(q)}
                    >
                      <PencilSimple size={14} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setDeleteTarget(q)}
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                </div>

                <p style={{ margin: "12px 0", fontWeight: 600 }}>{q.question_text}</p>

                <div className="two-col-grid" style={{ gap: "8px" }}>
                  {["A", "B", "C", "D"].map((letter) => {
                    const isCorrect = q.correct_option === letter;
                    return (
                      <div
                        key={letter}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "var(--radius-sm)",
                          border: `1px solid ${
                            isCorrect ? "var(--success-border)" : "var(--border-hairline)"
                          }`,
                          background: isCorrect ? "var(--success-bg)" : "var(--bg-subtle)",
                          fontSize: "13px",
                        }}
                      >
                        <strong className="mono">{letter}.</strong>{" "}
                        {q[`option_${letter.toLowerCase()}`]}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        title={editingQuestion ? "Edit Question" : "Add MCQ Question"}
        onClose={() => setFormOpen(false)}
        maxWidth={620}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleSaveQuestion} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="q-text">Question Prompt *</label>
            <textarea
              id="q-text"
              className="textarea"
              value={form.question_text}
              onChange={(e) => setForm({ ...form, question_text: e.target.value })}
              required
            />
          </div>

          <div className="two-col-grid">
            {["a", "b", "c", "d"].map((letter) => (
              <div className="form-field" key={letter}>
                <label htmlFor={`q-opt-${letter}`}>Option {letter.toUpperCase()} *</label>
                <input
                  id={`q-opt-${letter}`}
                  className="input"
                  value={form[`option_${letter}`]}
                  onChange={(e) =>
                    setForm({ ...form, [`option_${letter}`]: e.target.value })
                  }
                  required
                />
              </div>
            ))}
          </div>

          <div className="two-col-grid">
            <div className="form-field">
              <label htmlFor="q-correct">Correct Option *</label>
              <select
                id="q-correct"
                className="select"
                value={form.correct_option}
                onChange={(e) => setForm({ ...form, correct_option: e.target.value })}
              >
                <option value="A">Option A</option>
                <option value="B">Option B</option>
                <option value="C">Option C</option>
                <option value="D">Option D</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="q-marks">Marks *</label>
              <input
                id="q-marks"
                className="input mono"
                type="number"
                step="0.5"
                min="0.5"
                value={form.marks}
                onChange={(e) => setForm({ ...form, marks: e.target.value })}
                required
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingQuestion ? "Update Question" : "Save Question"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={bulkOpen}
        title="Bulk JSON Question Import"
        onClose={() => setBulkOpen(false)}
        maxWidth={640}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleBulkImport} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="qb-bulk">Questions JSON Array</label>
            <textarea
              id="qb-bulk"
              className="textarea mono"
              style={{ minHeight: "230px", fontSize: "12.5px" }}
              value={bulkJson}
              onChange={(e) => setBulkJson(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setBulkOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Importing..." : "Import Questions"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Question"
        message="Delete this question from the examination? Questions that already have student answers cannot be deleted."
        confirmLabel="Delete Question"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
