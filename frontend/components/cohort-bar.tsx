"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, Plus, Trash2, Users } from "lucide-react";
import { api, type Cohort, type CourseDetail } from "@/lib/api";

/**
 * The classroom part of every instructor menu: with no room chosen, the rooms as cards and "+ เพิ่มห้อง";
 * with one chosen, a way back to all rooms and to its roster.
 * The chosen room travels in the address as ?room=<name>; "+ เพิ่มห้อง" adds an empty room that a roster file
 * with a sheet of the same name fills later. With `pick`, "ทุกห้อง" shows the rooms as cards to choose from.
 */
export function CohortBar({ courseId, room, hrefFor, rosterLink = true, pick, actions, reload, onAdded, onDeleted }: {
  courseId: string | undefined;
  room: string | null;
  hrefFor: (room: string | null) => string;
  rosterLink?: boolean;
  /** the action word on each room card when no room is chosen, e.g. "ดูรายชื่อ" */
  pick?: string;
  onAdded?: (cohort: Cohort) => void;
  onDeleted?: (cohort: Cohort) => void;
  /** more buttons beside "+ เพิ่มห้อง" in the room frame, e.g. the roster import */
  actions?: ReactNode;
  /** change it to load the rooms again (after an import) */
  reload?: number;
}) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (courseId) api<CourseDetail>(`/courses/${courseId}`).then(setCourse).catch((e) => setError(e.message));
  }, [courseId, reload]);

  if (!courseId) return null;
  const chosen = course?.cohorts.find((c) => sameRoom(c.name, room));

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const made = await api<Cohort>(`/courses/${courseId}/cohorts`, { method: "POST", json: { name: name.trim() } });
      setCourse((c) => (c ? { ...c, cohorts: [...c.cohorts, made] } : c));
      setAdding(false);
      setName("");
      onAdded?.(made);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เพิ่มห้องไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  const inPicker = !!pick && !room && !!course;
  const addButton = !adding && (
    <button type="button" className="cohort-add" onClick={() => { setAdding(true); setError(""); }}>
      <Plus size={16} aria-hidden /> เพิ่มห้อง
    </button>
  );
  const addForm = adding && (
    <form className="cohort-add-form" onSubmit={add}>
      <label>
        ชื่อห้อง
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น CED-3DERA" maxLength={80} required autoFocus />
      </label>
      <button type="submit" disabled={busy || !name.trim()}>{busy ? "กำลังเพิ่ม…" : "เพิ่มห้อง"}</button>
      <button type="button" className="secondary" onClick={() => { setAdding(false); setName(""); setError(""); }}>ยกเลิก</button>
      <p>ห้องใหม่ยังไม่มีนักศึกษา · นำเข้ารายชื่อจาก Excel ที่หน้า &quot;รายวิชาและรายชื่อ&quot; โดยตั้งชื่อแผ่นงานให้ตรงกับชื่อห้อง</p>
    </form>
  );
  const errorLine = error && <p className="login-error" role="alert">{error}</p>;

  // no room chosen on a menu that picks one: the room cards, with "+ เพิ่มห้อง" in their heading
  if (inPicker) return (
    <section className="classroom-picker" aria-labelledby="cohort-picker-title">
      <div className="classroom-picker-heading is-row">
        <div>
          <h3 id="cohort-picker-title">ห้องเรียน · {course.code}</h3>
          <p>เลือกห้องเพื่อ{pick}</p>
        </div>
        <div className="classroom-picker-actions">{actions}{addButton}</div>
      </div>
      {addForm}
      {errorLine}
      <div className="classroom-picker-grid">
        {course.cohorts.map((c) => (
          <div className="room-card" key={c.id}>
            <Link className="classroom-choice-link" href={hrefFor(c.name)}>
              <span>{c.name}</span><small>นักศึกษา {c.students.length} คน</small><b>{pick} →</b>
            </Link>
            <DeleteRoom cohort={c} onDeleted={() => { setCourse((x) => (x ? { ...x, cohorts: x.cohorts.filter((y) => y.id !== c.id) } : x)); onDeleted?.(c); }} />
          </div>
        ))}
      </div>
      {course.cohorts.length === 0 && <p className="course-hint">ยังไม่มีห้อง — กด “เพิ่มห้อง” หรือนำเข้าไฟล์ Excel ที่เมนู “รายวิชาและรายชื่อ”</p>}
    </section>
  );

  return (
    <section className="cohort-bar" aria-label="ห้องเรียน">
      <div className="cohort-bar-row">
        {room ? (
          <>
            <Link className="cohort-back" href={hrefFor(null)}><ArrowLeft size={16} aria-hidden /> ทุกห้อง</Link>
            <span className="cohort-current">ห้อง <strong>{chosen?.name ?? room}</strong>{chosen && <small>{chosen.students.length} คน</small>}</span>
            {rosterLink && chosen && (
              <Link className="cohort-roster-link" href={`/instructor/students?course=${courseId}&room=${encodeURIComponent(chosen.name)}`}>
                <Users size={16} aria-hidden /> ดูรายชื่อ {chosen.name}
              </Link>
            )}
          </>
        ) : addButton}
      </div>
      {addForm}
      {room && course && !chosen && <p className="login-error" role="alert">ไม่พบห้อง {room} ในรายวิชานี้</p>}
      {errorLine}
    </section>
  );
}

/** Room names are unique within a course regardless of letter case. */
export const sameRoom = (a: string, b: string | null) => !!b && a.toLowerCase() === b.toLowerCase();

/**
 * The bin on a room card. Only a room without students can go (the API refuses the rest, since their
 * evaluations and feedback hang on the room), and only after a second click to confirm.
 */
export function DeleteRoom({ cohort, onDeleted }: { cohort: Pick<Cohort, "id" | "name" | "students">; onDeleted: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = cohort.students.length;

  // a modal <dialog> sits in the middle of the screen, dims the page, keeps focus inside and closes on Esc
  const open = () => { setError(""); dialog.current?.showModal(); };
  const close = () => dialog.current?.close();

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/cohorts/${cohort.id}`, { method: "DELETE" });
      close();
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ลบห้องไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="room-delete" aria-label={`ลบห้อง ${cohort.name}`} title={`ลบห้อง ${cohort.name}`} onClick={open}>
        <Trash2 size={18} aria-hidden />
      </button>
      <dialog ref={dialog} className="room-delete-dialog" aria-labelledby={`del-${cohort.id}`}
        onCancel={(e) => { if (busy) e.preventDefault(); }}
        onClick={(e) => { if (e.target === dialog.current && !busy) close(); }}>
        <div className="room-delete-body">
          <span className={count > 0 ? "room-delete-icon is-warn" : "room-delete-icon"} aria-hidden>
            {count > 0 ? <AlertTriangle size={26} /> : <Trash2 size={26} />}
          </span>
          <h2 id={`del-${cohort.id}`}>{count > 0 ? `ลบห้อง ${cohort.name} ไม่ได้` : `ลบห้อง ${cohort.name}?`}</h2>
          {count > 0
            ? <p>ห้องนี้มีนักศึกษา {count} คน ผลประเมินและ Feedback ของนักศึกษาผูกกับห้องนี้ จึงลบได้เฉพาะห้องที่ยังไม่มีนักศึกษา</p>
            : <p>กลุ่มที่ว่างในห้องนี้จะถูกลบด้วย และกู้คืนไม่ได้</p>}
          {error && <p className="room-delete-error" role="alert">{error}</p>}
          <div className="room-delete-actions">
            {count > 0 ? (
              <button type="button" className="secondary" onClick={close} autoFocus>ปิด</button>
            ) : (
              <>
                <button type="button" className="secondary" onClick={close} disabled={busy} autoFocus>ยกเลิก</button>
                <button type="button" className="danger" onClick={remove} disabled={busy}>{busy ? "กำลังลบ…" : "ลบห้อง"}</button>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
