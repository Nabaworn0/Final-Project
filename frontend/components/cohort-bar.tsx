"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeftRight, Plus, Users } from "lucide-react";
import { DeleteButton, EditButton } from "@/components/item-actions";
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
      <p>ห้องใหม่ยังไม่มีนักศึกษา · นำเข้ารายชื่อจาก Excel ที่หน้า &quot;รายชื่อ&quot; โดยตั้งชื่อแผ่นงานให้ตรงกับชื่อห้อง</p>
    </form>
  );
  const errorLine = error && <p className="login-error" role="alert">{error}</p>;

  // no room chosen on a menu that picks one: the room cards, with "+ เพิ่มห้อง" in their heading
  if (inPicker) return (
    <section className="classroom-picker" aria-labelledby="cohort-picker-title">
      <div className="classroom-picker-heading is-row">
        <div>
          <h3 id="cohort-picker-title">ห้องเรียน · {course.code} · {course.semester}/{course.academic_year}</h3>
          <p>เลือกห้องเพื่อ{pick}</p>
        </div>
        <div className="classroom-picker-actions">
          <Link className="cohort-add is-switch" href={coursesHref(hrefFor(null))}><ArrowLeftRight size={16} aria-hidden /> เปลี่ยนรายวิชา</Link>
          {actions}{addButton}
        </div>
      </div>
      {addForm}
      {errorLine}
      <div className="classroom-picker-grid">
        {course.cohorts.map((c) => (
          <div className="room-card" key={c.id}>
            <Link className="classroom-choice-link" href={hrefFor(c.name)}>
              <span>{c.name}</span><small>นักศึกษา {c.students.length} คน</small><b>{pick} →</b>
            </Link>
            <RoomTools cohort={c}
              onRenamed={(made) => { setCourse((x) => (x ? { ...x, cohorts: x.cohorts.map((y) => (y.id === made.id ? made : y)) } : x)); onAdded?.(made); }}
              onDeleted={() => { setCourse((x) => (x ? { ...x, cohorts: x.cohorts.filter((y) => y.id !== c.id) } : x)); onDeleted?.(c); }} />
          </div>
        ))}
      </div>
      {course.cohorts.length === 0 && <p className="course-hint">ยังไม่มีห้อง — กด “เพิ่มห้อง” หรือนำเข้าไฟล์ Excel ที่เมนู “รายชื่อ”</p>}
    </section>
  );

  return (
    <section className="cohort-bar" aria-label="ห้องเรียน">
      <div className="cohort-bar-row">
        {room ? (
          <>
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
/** The same menu address showing the course cards, to switch to another course or term. */
function coursesHref(href: string) {
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  q.delete("course");
  q.delete("room");
  q.set("courses", "");
  return `${path}?${q.toString().replace(/courses=(&|$)/, "courses$1")}`;
}

export const sameRoom = (a: string, b: string | null) => !!b && a.toLowerCase() === b.toLowerCase();

/** The pencil and the bin on a room card. Renaming changes which sheet of a roster file fills the room. */
function RoomTools({ cohort, onRenamed, onDeleted }: { cohort: Cohort; onRenamed: (c: Cohort) => void; onDeleted: () => void }) {
  const count = cohort.students.length;
  return (
    <div className="card-tools">
      <EditButton what={`ห้อง ${cohort.name}`} onDone={() => {}}
        save={async (f) => onRenamed(await api<Cohort>(`/cohorts/${cohort.id}`, { method: "PATCH", json: { name: String(f.get("name")).trim() } }))}>
        <label>ชื่อห้อง<input name="name" defaultValue={cohort.name} maxLength={80} required autoFocus /></label>
        <p className="modal-note">การนำเข้า Excel จะเติมนักศึกษาเข้าห้องที่ชื่อตรงกับชื่อแผ่นงาน</p>
      </EditButton>
      <DeleteButton what={`ห้อง ${cohort.name}`}
        note="กลุ่มที่ว่างในห้องนี้จะถูกลบด้วย และกู้คืนไม่ได้"
        blocked={count > 0 ? `ห้องนี้มีนักศึกษา ${count} คน ผลประเมินและ Feedback ของนักศึกษาผูกกับห้องนี้ จึงลบได้เฉพาะห้องที่ยังไม่มีนักศึกษา` : undefined}
        run={() => api(`/cohorts/${cohort.id}`, { method: "DELETE" })} onDone={onDeleted} />
    </div>
  );
}
