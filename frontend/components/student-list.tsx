"use client";

import { useState, type ReactNode } from "react";
import { ChevronRight, CircleCheck, CircleDashed } from "lucide-react";

type Listed = { enrollment_id: string; seq: number; full_name: string; student_number: string | null; group_number: number | null };

export const groupLabel = (s: { group_number: number | null }) => (s.group_number ? `กลุ่มที่ ${s.group_number}` : "ยังไม่มีกลุ่ม");

/** The students of a room, one per line, with status buttons, a search box and a group filter. A line opens the student. */
export function StudentList<T extends Listed>({ students, room, filters, columns, searchLabel, searchIn, emptyText, onOpen }: {
  students: T[];
  room: string;
  /** status buttons after "ทั้งหมด" */
  filters: { label: string; test: (s: T) => boolean }[];
  /** the one or two columns after the name */
  columns: { head: string; cell: (s: T) => ReactNode }[];
  searchLabel: string;
  /** what the search looks in besides the name and student number */
  searchIn?: (s: T) => string[];
  emptyText: string;
  onOpen: (s: T) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(0);
  const [group, setGroup] = useState("all");

  const all = [{ label: "ทั้งหมด", test: () => true }, ...filters];
  const groups = [...new Set(students.map((s) => s.group_number).filter((g): g is number => g !== null))].sort((x, y) => x - y);
  const picked = group === "none" || groups.includes(Number(group)) ? group : "all"; // another room may not have that group
  const q = query.trim().toLowerCase();
  const inGroup = students.filter((s) => picked === "all" || String(s.group_number ?? "none") === picked);
  const shown = inGroup.filter((s) => all[status].test(s)
    && (!q || [s.full_name, s.student_number ?? "", ...(searchIn?.(s) ?? [])].some((x) => x.toLowerCase().includes(q))))
    .sort((x, y) => x.seq - y.seq);

  return (
    <>
      <div className="plan-filters" role="group" aria-label="สถานะ">
        {all.map((f, i) => (
          <button key={f.label} type="button" aria-pressed={i === status} className={i === status ? "is-on" : ""} onClick={() => setStatus(i)}>
            {f.label} ({inGroup.filter((s) => f.test(s)).length})
          </button>
        ))}
      </div>
      <div className="plan-tools">
        <input className="plan-search" type="search" placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="ค้นหานักศึกษา" />
        {groups.length > 0 && (
          <select value={picked} onChange={(e) => setGroup(e.target.value)} aria-label="กลุ่ม">
            <option value="all">ทุกกลุ่ม</option>
            {groups.map((g) => <option key={g} value={g}>กลุ่มที่ {g}</option>)}
            {students.some((s) => s.group_number === null) && <option value="none">ยังไม่มีกลุ่ม</option>}
          </select>
        )}
      </div>
      <section className={`plan-list${columns.length === 1 ? " is-narrow" : ""}`} aria-label={`รายชื่อนักศึกษาห้อง ${room}`}>
        <div className="plan-list-head" aria-hidden><span>ที่</span><span>นักศึกษา</span>{columns.map((c) => <span key={c.head}>{c.head}</span>)}<span /></div>
        {shown.length === 0 && <p className="plan-list-empty">{students.length ? "ไม่พบนักศึกษาตามที่เลือก" : emptyText}</p>}
        {shown.map((s) => (
          <button key={s.enrollment_id} type="button" className="plan-list-row" onClick={() => onOpen(s)}>
            <span className="plan-list-seq">{s.seq}</span>
            <span><strong>{s.full_name}</strong><small>{s.student_number ?? "—"} · {groupLabel(s)}</small></span>
            {columns.map((c) => <span key={c.head}>{c.cell(s)}</span>)}
            <ChevronRight size={18} aria-hidden />
          </button>
        ))}
      </section>
      <p className="muted" aria-live="polite">แสดง {shown.length} จาก {students.length} คน</p>
    </>
  );
}

export function Mark({ kind, children }: { kind: "ok" | "none"; children: ReactNode }) {
  const Icon = kind === "ok" ? CircleCheck : CircleDashed;
  return <span className={`plan-mark is-${kind}`}><Icon size={17} aria-hidden /> {children}</span>;
}
