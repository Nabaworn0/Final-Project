"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Disc3, GripVertical, Plus, UserCog } from "lucide-react";
import { WithRoom, type ChosenRoom } from "@/components/chosen-room";
import { ExamOfRoom } from "@/components/exam-class";
import { GroupWheel } from "@/components/group-wheel";
import { DeleteButton, EditButton } from "@/components/item-actions";
import { Modal } from "@/components/modal";
import { useUser } from "@/components/session";
import { api, type Cohort, type CourseDetail, type Group, type User } from "@/lib/api";

export default function Page() {
  return <Suspense><WithRoom>{(room) => <Grouping room={room} />}</WithRoom></Suspense>;
}

const PARTS = [
  { kind: null, label: "ซ้อมสอน" },
  { kind: "midterm", label: "สอบกลางภาค" },
  { kind: "final", label: "สอบปลายภาค" },
] as const;

/** Every grouping of the room in one menu: the practice groups, and the exam groups of the midterm and the final. */
function Grouping({ room }: { room: ChosenRoom }) {
  const asked = useSearchParams().get("kind");
  const kind = asked === "midterm" || asked === "final" ? asked : null;
  return (
    <div className="course-workspace">
      <nav className="group-parts" aria-label="จัดกลุ่มสำหรับ">
        {PARTS.map((p) => (
          <Link key={p.label} href={p.kind ? `/instructor/students?kind=${p.kind}` : "/instructor/students"} replace scroll={false} aria-current={kind === p.kind ? "page" : undefined}>{p.label}</Link>
        ))}
      </nav>
      {kind ? <ExamOfRoom key={kind} room={room} kind={kind} arrange /> : <ResponsibleWorkspace {...room} />}
    </div>
  );
}

function ResponsibleWorkspace({ courseId, id }: ChosenRoom) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [instructors, setInstructors] = useState<User[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<CourseDetail>(`/courses/${courseId}`).then(setCourse).catch((e) => setError(e.message));
  }, [courseId]);
  const loadInstructors = useCallback(() => {
    api<User[]>("/users?role=instructor").then(setInstructors).catch(() => {});
  }, []);
  useEffect(() => { load(); loadInstructors(); }, [load, loadInstructors]);

  const cohort = course?.cohorts.find((c) => c.id === id) ?? null;


  return (
    <div className="course-workspace responsible-workspace">

      {error && <p className="form-message is-error" role="alert">{error}</p>}

      {cohort && cohort.students.length === 0 && (
        <p className="course-hint">ห้องนี้ยังไม่มีนักศึกษา — นำเข้าไฟล์ Excel ที่เมนู “รายชื่อ” โดยตั้งชื่อแผ่นงานว่า “{cohort.name}” (และ “แบ่งกลุ่ม {cohort.name}” ถ้ามีการแบ่งกลุ่ม)</p>
      )}
      {cohort && <ClassroomGroups cohort={cohort} instructors={instructors} onChange={load} onInstructors={() => { loadInstructors(); load(); }} onError={setError} />}
    </div>
  );
}

function ClassroomGroups({ cohort, instructors, onChange, onInstructors, onError }: {
  cohort: Cohort; instructors: User[]; onChange: () => void; onInstructors: () => void; onError: (m: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [wheel, setWheel] = useState(false);
  const [people, setPeople] = useState(false);
  const assigned = cohort.groups.filter((g) => g.instructor).length;
  const unassigned = cohort.students.filter((s) => s.group_number === null);
  const active = instructors.filter((u) => u.is_active);

  async function moveStudent(studentId: string, groupId: string) {
    try {
      await api(`/cohorts/${cohort.id}/students/${studentId}`, { method: "PATCH", json: { group_id: groupId || null } });
      onChange();
    } catch (e) { onError((e as Error).message); }
  }

  async function addGroup() {
    try {
      await api(`/cohorts/${cohort.id}/groups`, { method: "POST", json: {} });
      onChange();
    } catch (e) { onError((e as Error).message); }
  }

  // drag a student's row onto a group card (or back to "not grouped"); "" means no group
  const dropZone = (groupId: string) => ({
    onDragOver: (e: React.DragEvent) => { if (dragging) { e.preventDefault(); setOver(groupId); } },
    onDragLeave: () => setOver((o) => (o === groupId ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain") || dragging;
      setOver(null);
      setDragging(null);
      if (id) moveStudent(id, groupId);
    },
  });
  const dragRow = (studentId: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("text/plain", studentId); e.dataTransfer.effectAllowed = "move"; setDragging(studentId); },
    onDragEnd: () => { setDragging(null); setOver(null); },
    className: dragging === studentId ? "is-dragging" : undefined,
  });

  const groupSelect = (studentId: string, current: number | null, label: string) => (
    <div className="student-group-control">
      <select aria-label={`กลุ่มของ ${label}`} value={cohort.groups.find((g) => g.number === current)?.id ?? ""} onChange={(e) => moveStudent(studentId, e.target.value)}>
        <option value="">ยังไม่จัดกลุ่ม</option>
        {cohort.groups.map((g) => <option key={g.id} value={g.id}>กลุ่มที่ {g.number}</option>)}
      </select>
    </div>
  );

  return (
    <>
      <section className="responsible-summary">
        <span>ห้องเรียน <strong>{cohort.name}</strong></span>
        <span>นักศึกษาทั้งหมด <strong>{cohort.students.length}</strong></span>
        <span>จำนวนกลุ่ม <strong>{cohort.groups.length}</strong></span>
        <span>มีอาจารย์แล้ว <strong>{assigned} / {cohort.groups.length} กลุ่ม</strong></span>
      </section>

      <div className="group-toolbar">
        <button type="button" className="group-tool is-wheel" onClick={() => setWheel(true)}><Disc3 size={18} aria-hidden /> สุ่มจัดกลุ่ม</button>
        <button type="button" className="group-tool" onClick={() => setPeople(true)}><UserCog size={18} aria-hidden /> รายชื่ออาจารย์</button>
        <button type="button" className="group-tool" onClick={addGroup}><Plus size={18} aria-hidden /> เพิ่มกลุ่มที่ {cohort.groups.length + 1}</button>
        <p className="course-hint">ลากชื่อนักศึกษาไปวางในกลุ่มที่ต้องการ หรือเลือกกลุ่มจากช่องท้ายแถว</p>
      </div>

      <section className="teacher-group-grid" aria-label={`การแบ่งกลุ่มห้อง ${cohort.name}`}>
        {cohort.groups.map((group) => {
          const members = cohort.students.filter((s) => s.group_number === group.number);
          return (
            <article className={`teacher-group-card${over === group.id ? " is-drop" : ""}`} key={group.id} {...dropZone(group.id)}>
              <header>
                <div><h3>กลุ่มที่ {group.number}</h3><small>{members.length} คน</small></div>
                <InstructorSelect group={group} instructors={active} taken={cohort.groups} onChange={onChange} />
                {members.length === 0 && <DeleteGroup group={group} onChange={onChange} />}
              </header>
              <div className="course-table-wrap">
                <table>
                  <thead><tr><th aria-label="ลาก" /><th>ที่</th><th>นักศึกษา</th><th>จัดกลุ่ม</th></tr></thead>
                  <tbody>
                    {!members.length && <tr><td className="sheet-empty-cell" colSpan={4}>ลากชื่อนักศึกษามาวางที่นี่</td></tr>}
                    {members.map((e, i) => (
                      <tr key={e.student.id} {...dragRow(e.student.id)}>
                        <td className="drag-grip" aria-hidden><GripVertical size={16} /></td>
                        <td>{i + 1}</td>
                        <td className="group-student"><strong>{e.student.full_name}</strong><small>{e.student.student_number ?? "—"}</small></td>
                        <td>{groupSelect(e.student.id, e.group_number, e.student.full_name)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          );
        })}
      </section>

      {(unassigned.length > 0 || dragging) && (
        <section className={`unassigned-students${over === "" ? " is-drop" : ""}`} {...dropZone("")}>
          <div><h3>นักศึกษาที่ยังไม่จัดกลุ่ม ({unassigned.length})</h3></div>
          <div className="course-table-wrap">
            <table>
              <thead><tr><th aria-label="ลาก" /><th>รหัสนักศึกษา</th><th>ชื่อ–นามสกุล</th><th>เลือกกลุ่ม</th></tr></thead>
              <tbody>
                {!unassigned.length && <tr><td className="sheet-empty-cell" colSpan={4}>วางที่นี่เพื่อนำออกจากกลุ่ม</td></tr>}
                {unassigned.map((e) => (
                  <tr key={e.student.id} {...dragRow(e.student.id)}>
                    <td className="drag-grip" aria-hidden><GripVertical size={16} /></td>
                    <td>{e.student.student_number ?? "—"}</td><td>{e.student.full_name}</td><td>{groupSelect(e.student.id, null, e.student.full_name)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal open={wheel} onClose={() => setWheel(false)} title="สุ่มจัดกลุ่ม" wide>
        <GroupWheel cohort={cohort} instructors={active} onChange={onChange} onError={onError} />
      </Modal>
      <Modal open={people} onClose={() => setPeople(false)} title="รายชื่ออาจารย์" wide>
        <InstructorManager instructors={active} onChange={onInstructors} />
      </Modal>
    </>
  );
}

/** The instructor of a group. Someone already leading another group of this room is not offered again. */
function InstructorSelect({ group, instructors, taken, onChange }: { group: Group; instructors: User[]; taken: Group[]; onChange: () => void }) {
  const [error, setError] = useState("");
  const busy = new Set(taken.filter((g) => g.id !== group.id && g.instructor).map((g) => g.instructor!.id));
  const options = instructors.filter((u) => !busy.has(u.id) || u.id === group.instructor?.id);
  async function save(value: string) {
    setError("");
    try {
      await api(`/groups/${group.id}`, { method: "PATCH", json: { instructor_id: value || null } });
      onChange();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className={`group-teacher ${group.instructor ? "is-assigned" : ""}`}>
      <label htmlFor={`teacher-${group.id}`}>อาจารย์ผู้รับผิดชอบ</label>
      <select id={`teacher-${group.id}`} value={group.instructor?.id ?? ""} onChange={(e) => save(e.target.value)}>
        <option value="">ยังไม่มอบหมาย</option>
        {group.instructor && !options.some((u) => u.id === group.instructor!.id) && <option value={group.instructor.id}>{group.instructor.full_name}</option>}
        {options.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
      </select>
      {error && <small className="group-teacher-error">{error}</small>}
    </div>
  );
}

function DeleteGroup({ group, onChange }: { group: Group; onChange: () => void }) {
  return (
    <DeleteButton what={`กลุ่มที่ ${group.number}`} note="กลุ่มนี้ยังไม่มีนักศึกษา"
      run={() => api(`/groups/${group.id}`, { method: "DELETE" })} onDone={onChange} />
  );
}

/** Add, rename or switch off instructor accounts. Switching one off keeps the evaluations they gave. */
function InstructorManager({ instructors, onChange }: { instructors: User[]; onChange: () => void }) {
  const me = useUser();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await api("/users/instructors", { method: "POST", json: Object.fromEntries(new FormData(form)) });
      form.reset();
      onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="instructor-manager">
      <ul className="instructor-list">
        {instructors.map((u) => (
          <li key={u.id}>
            <span><strong>{u.full_name}{u.id === me.id && <em> (คุณ)</em>}</strong><small>{u.email}</small></span>
            {u.id !== me.id && <div className="card-tools">
              <EditButton what={`อาจารย์ ${u.full_name}`} onDone={onChange}
                save={(f) => api(`/users/${u.id}`, { method: "PATCH", json: { full_name: String(f.get("full_name")).trim(), email: String(f.get("email")).trim() } })}>
                <label>ชื่อ–สกุล<input name="full_name" defaultValue={u.full_name} required maxLength={200} autoFocus /></label>
                <label>อีเมล<input name="email" type="email" defaultValue={u.email} required /></label>
              </EditButton>
              <DeleteButton what={`อาจารย์ ${u.full_name}`} permanent={false} onDone={onChange}
                note="บัญชีจะถูกปิด เข้าสู่ระบบไม่ได้ และไม่แสดงให้เลือกเป็นอาจารย์ประจำกลุ่ม ผลประเมินที่เคยให้ไว้ยังอยู่ (แอดมินเปิดบัญชีคืนได้)"
                run={() => api(`/users/${u.id}`, { method: "PATCH", json: { is_active: false } })} />
            </div>}
          </li>
        ))}
        {!instructors.length && <li className="muted">ยังไม่มีบัญชีอาจารย์</li>}
      </ul>
      <form className="modal-form instructor-add" onSubmit={add}>
        <h3>เพิ่มอาจารย์</h3>
        <div className="modal-form-row">
          <label>ชื่อ–สกุล<input name="full_name" required maxLength={200} /></label>
          <label>อีเมล<input name="email" type="email" required placeholder="name@kmutnb.ac.th" /></label>
        </div>
        <label>รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัว · ให้อาจารย์เปลี่ยนเมื่อเข้าครั้งแรก)<input name="initial_password" minLength={8} required autoComplete="off" /></label>
        {error && <p className="form-message is-error" role="alert">{error}</p>}
        <div className="modal-actions"><button type="submit" disabled={busy}>{busy ? "กำลังเพิ่ม…" : "เพิ่มอาจารย์"}</button></div>
      </form>
    </div>
  );
}
