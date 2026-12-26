"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useRoom } from "@/components/chosen-room";
import { DeleteButton, EditButton } from "@/components/item-actions";
import { api, type Cohort, type CourseDetail } from "@/lib/api";

/** The rooms of a course as cards, with "+ เพิ่มห้อง": the one place where the instructor picks a room (รายชื่อ menu).
 *  A new room is empty; a roster file fills it later. */
export function CohortBar({ courseId, onChanged }: { courseId: string; onChanged: () => void }) {
  const { choose } = useRoom();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<CourseDetail>(`/courses/${courseId}`).then(setCourse).catch((e) => setError(e.message));
  }, [courseId]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const made = await api<Cohort>(`/courses/${courseId}/cohorts`, { method: "POST", json: { name: name.trim() } });
      setCourse((c) => (c ? { ...c, cohorts: [...c.cohorts, made] } : c));
      setAdding(false);
      setName("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "เพิ่มห้องไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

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

  if (!course) return errorLine || <p className="muted">กำลังโหลด…</p>;
  return (
    <section className="classroom-picker" aria-label="ห้องเรียน">
      <div className="classroom-picker-heading is-row is-tools">
        <div className="classroom-picker-actions">{addButton}</div>
      </div>
      {addForm}
      {errorLine}
      <div className="classroom-picker-grid">
        {course.cohorts.map((c) => (
          <div className="room-card" key={c.id}>
            <Link className="classroom-choice-link" href={`/instructor/courses?course=${courseId}&room=${encodeURIComponent(c.name)}`}
              onClick={() => choose({ courseId, id: c.id, name: c.name })}>
              <span>{c.name}</span><small>นักศึกษา {c.students.length} คน</small><b>เข้าห้อง →</b>
            </Link>
            <RoomTools cohort={c}
              onRenamed={(made) => { setCourse((x) => (x ? { ...x, cohorts: x.cohorts.map((y) => (y.id === made.id ? made : y)) } : x)); onChanged(); }}
              onDeleted={() => { setCourse((x) => (x ? { ...x, cohorts: x.cohorts.filter((y) => y.id !== c.id) } : x)); onChanged(); }} />
          </div>
        ))}
      </div>
      {course.cohorts.length === 0 && <p className="course-hint">ยังไม่มีห้อง — กด “เพิ่มห้อง” หรือนำเข้าไฟล์ Excel ที่เมนู “รายชื่อ”</p>}
    </section>
  );
}

/** Room names are unique within a course regardless of letter case. */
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
        note="กลุ่มที่ว่างในห้องนี้จะถูกลบด้วย"
        blocked={count > 0 ? `ห้องนี้มีนักศึกษา ${count} คน ผลประเมินและ Feedback ของนักศึกษาผูกกับห้องนี้ จึงลบได้เฉพาะห้องที่ยังไม่มีนักศึกษา` : undefined}
        run={() => api(`/cohorts/${cohort.id}`, { method: "DELETE" })} onDone={onDeleted} />
    </div>
  );
}
