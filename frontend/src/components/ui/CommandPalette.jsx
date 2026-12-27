import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";

function CommandPaletteInner({
  onClose,
  pages = [],
  students = [],
  exams = [],
  onSelectPage,
  onSelectStudent,
  onSelectExam,
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    const matchedPages = pages.filter(
      (p) => !q || p.label.toLowerCase().includes(q) || (p.group || "").toLowerCase().includes(q)
    );
    matchedPages.forEach((p) =>
      list.push({
        id: `page-${p.to}`,
        group: "Pages",
        label: p.label,
        sub: p.group || "Go to page",
        action: () => onSelectPage(p.to),
      })
    );

    const matchedStudents = students
      .filter((s) => {
        if (!q) return false;
        const name = String(s.full_name || s.name || "").toLowerCase();
        const reg = String(s.register_number || "").toLowerCase();
        const email = String(s.email || "").toLowerCase();
        return name.includes(q) || reg.includes(q) || email.includes(q);
      })
      .slice(0, 6);
    matchedStudents.forEach((s) =>
      list.push({
        id: `stu-${s.student_id}`,
        group: "Students",
        label: s.full_name || s.name || `Student ${s.student_id}`,
        sub: s.register_number || s.email || "",
        action: () => onSelectStudent?.(s),
      })
    );

    const matchedExams = exams
      .filter((e) => {
        if (!q) return false;
        const name = String(e.exam_name || "").toLowerCase();
        const subject = String(e.subject || "").toLowerCase();
        return name.includes(q) || subject.includes(q);
      })
      .slice(0, 6);
    matchedExams.forEach((e) =>
      list.push({
        id: `exam-${e.exam_id}`,
        group: "Exams",
        label: e.exam_name || `Exam ${e.exam_id}`,
        sub: `${e.subject || ""} ${String(e.mode || "").toLowerCase()}`.trim(),
        action: () => onSelectExam?.(e),
      })
    );

    return list;
  }, [query, pages, students, exams, onSelectPage, onSelectStudent, onSelectExam]);

  const safeIndex = Math.min(activeIndex, Math.max(0, items.length - 1));

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter" && items[safeIndex]) {
      event.preventDefault();
      items[safeIndex].action();
      onClose();
    }
  }

  let lastGroup = "";

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search pages, students, and exams"
        onKeyDown={handleKeyDown}
      >
        <div className="palette-search">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to page, student, or exam..."
            aria-label="Search command palette"
          />
          <button
            type="button"
            className="ghost-button small-button"
            onClick={onClose}
            aria-label="Close search"
          >
            Esc
          </button>
        </div>

        <div className="palette-list" role="listbox">
          {items.length === 0 ? (
            <div style={{ padding: "24px 14px", textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
              No matches for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              return (
                <div key={item.id}>
                  {showGroup && <div className="palette-group-label">{item.group}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === safeIndex}
                    className="palette-option"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.action();
                      onClose();
                    }}
                  >
                    <span>{item.label}</span>
                    {item.sub && <span className="palette-option-sub">{item.sub}</span>}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function CommandPalette(props) {
  if (!props.open) return null;
  return <CommandPaletteInner {...props} />;
}
