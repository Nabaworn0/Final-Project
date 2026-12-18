"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { api, type Cohort, type CourseDetail, type CourseSummary, type Group, type User } from "@/lib/api";

export default function Page() {
  return <Suspense><ResponsibleWorkspace /></Suspense>;
}

function splitName(fullName: string) {
  const [first = "", ...rest] = fullName.trim().split(/\s+/);
  return { first, last: rest.join(" ") };
}

function ResponsibleWorkspace() {
  const params = useSearchParams();
  const [courseId, setCourseId] = useState<string | null>(params.get("course"));
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [instructors, setInstructors] = useState<User[]>([]);
  const [error, setError] = useState("");
  const cohortId = params.get("cohort");
  const room = params.get("room");

  useEffect(() => {
    if (!courseId) api<CourseSummary[]>("/courses").then((list) => setCourseId(list[0]?.id ?? "")).catch((e) => setError(e.message));
  }, [courseId]);
  const load = useCallback(() => {
    if (courseId) api<CourseDetail>(`/courses/${courseId}`).then(setCourse).catch((e) => setError(e.message));
  }, [courseId]);
  useEffect(() => {
    load();
    api<User[]>("/users?role=instructor").then(setInstructors).catch(() => {});
  }, [load]);

  const cohort = course?.cohorts.find((c) => c.id === cohortId || sameRoom(c.name, room)) ?? null;
  const roomHref = (r: string | null) => `/instructor/students?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  return (
    <div className="course-workspace responsible-workspace">
      <section className="course-current">
        <div>
          <h2>{cohort ? `รายชื่อห้อง ${cohort.name}` : "เลือกห้องเรียน"}</h2>
          <p>{cohort ? "นักศึกษาแบ่งเป็นกลุ่มตามห้องฝึกสอน โดยมีอาจารย์ผู้รับผิดชอบกลุ่มละ 1 คน" : "เลือกห้องเรียนเพื่อดูรายชื่อ การแบ่งกลุ่ม และอาจารย์ผู้รับผิดชอบ"}</p>
        </div>
      </section>
      <CohortBar courseId={courseId ?? undefined} room={cohort?.name ?? room} hrefFor={roomHref} rosterLink={false} onAdded={load} />

      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {courseId === "" && <section className="course-panel course-empty">ยังไม่มีรายวิชา — เริ่มจากเมนู “รายวิชาและรายชื่อ”</section>}

      {course && !cohort && (
        <section className="classroom-picker" aria-labelledby="responsible-classroom-title">
          <div className="classroom-picker-heading">
            <h3 id="responsible-classroom-title">ห้องเรียน · {course.code}</h3>
            <p>เลือกห้องเพื่อดูนักศึกษาแต่ละกลุ่มและอาจารย์ผู้รับผิดชอบ</p>
          </div>
          <div className="classroom-picker-grid">
            {course.cohorts.map((c) => (
              <Link className="classroom-choice-link" href={roomHref(c.name)} key={c.id}>
                <span>{c.name}</span><small>นักศึกษา {c.students.length} คน</small><b>ดูรายชื่อ →</b>
              </Link>
            ))}
          </div>
          {course.cohorts.length === 0 && <p className="course-hint">ยังไม่มีห้อง — กด “เพิ่มห้อง” หรือนำเข้าไฟล์ Excel ที่เมนู “รายวิชาและรายชื่อ”</p>}
        </section>
      )}

      {cohort && cohort.students.length === 0 && (
        <p className="course-hint">ห้องนี้ยังไม่มีนักศึกษา — นำเข้าไฟล์ Excel ที่เมนู “รายวิชาและรายชื่อ” โดยตั้งชื่อแผ่นงานว่า “{cohort.name}” (และ “แบ่งกลุ่ม {cohort.name}” ถ้ามีการแบ่งกลุ่ม)</p>
      )}
      {cohort && <ClassroomGroups cohort={cohort} instructors={instructors} onChange={load} onError={setError} />}
    </div>
  );
}

function ClassroomGroups({ cohort, instructors, onChange, onError }: {
  cohort: Cohort; instructors: User[]; onChange: () => void; onError: (m: string) => void;
}) {
  const assigned = cohort.groups.filter((g) => g.instructor).length;
  const unassigned = cohort.students.filter((s) => s.group_number === null);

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

      <section className="teacher-group-grid" aria-label={`การแบ่งกลุ่มห้อง ${cohort.name}`}>
        {cohort.groups.map((group) => {
          const members = cohort.students.filter((s) => s.group_number === group.number);
          return (
            <article className="teacher-group-card" key={group.id}>
              <header>
                <div><h3>กลุ่มที่ {group.number}</h3></div>
                <InstructorSelect group={group} instructors={instructors} onChange={onChange} />
              </header>
              <GroupMeta group={group} empty={members.length === 0} onChange={onChange} />
              <div className="course-table-wrap">
                <table>
                  <thead><tr><th>ลำดับที่</th><th>รหัสนักศึกษา</th><th>ชื่อ</th><th>สกุล</th><th>จัดกลุ่ม</th></tr></thead>
                  <tbody>
                    {!members.length && <tr><td className="sheet-empty-cell" colSpan={5}>ยังไม่มีนักศึกษาในกลุ่มนี้</td></tr>}
                    {members.map((e, i) => {
                      const name = splitName(e.student.full_name);
                      return (
                        <tr key={e.student.id}>
                          <td>{i + 1}</td><td>{e.student.student_number ?? "—"}</td><td>{name.first}</td><td>{name.last || "—"}</td>
                          <td>{groupSelect(e.student.id, e.group_number, e.student.full_name)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </article>
          );
        })}
      </section>

      <div className="course-actions"><button type="button" className="secondary" onClick={addGroup}>+ เพิ่มกลุ่มที่ {cohort.groups.length + 1}</button></div>

      {unassigned.length > 0 && (
        <section className="unassigned-students">
          <div><h3>นักศึกษาที่ยังไม่จัดกลุ่ม ({unassigned.length})</h3></div>
          <div className="course-table-wrap">
            <table>
              <thead><tr><th>รหัสนักศึกษา</th><th>ชื่อ–นามสกุล</th><th>เลือกกลุ่ม</th></tr></thead>
              <tbody>
                {unassigned.map((e) => (
                  <tr key={e.student.id}><td>{e.student.student_number ?? "—"}</td><td>{e.student.full_name}</td><td>{groupSelect(e.student.id, null, e.student.full_name)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="course-hint">ย้ายหรือนำนักศึกษาออกจากกลุ่ม เปลี่ยนอาจารย์ผู้รับผิดชอบ และกำหนดห้อง/วันเวลาฝึกสอนได้ในแต่ละกลุ่ม</p>
    </>
  );
}

function InstructorSelect({ group, instructors, onChange }: { group: Group; instructors: User[]; onChange: () => void }) {
  const [error, setError] = useState("");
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
        {instructors.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
      </select>
      {error && <small className="group-teacher-error">{error}</small>}
    </div>
  );
}

function GroupMeta({ group, empty, onChange }: { group: Group; empty: boolean; onChange: () => void }) {
  const [room, setRoom] = useState(group.room ?? "");
  const [schedule, setSchedule] = useState(group.schedule ?? "");
  const [error, setError] = useState("");
  const dirty = room !== (group.room ?? "") || schedule !== (group.schedule ?? "");

  async function save() {
    setError("");
    try {
      await api(`/groups/${group.id}`, { method: "PATCH", json: { room: room || null, schedule: schedule || null } });
      onChange();
    } catch (e) { setError((e as Error).message); }
  }
  async function remove() {
    try {
      await api(`/groups/${group.id}`, { method: "DELETE" });
      onChange();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="group-meta">
      <label>ห้องฝึกสอน<input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="เช่น WWS-52-701" /></label>
      <label>วันและเวลา<input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="เช่น จันทร์ 09:00-12:00" /></label>
      <button type="button" disabled={!dirty} onClick={save}>บันทึก</button>
      {(error || empty) && (
        <div style={{ gridColumn: "1/-1", display: "flex", gap: 12 }}>
          {empty && <button type="button" className="danger-link" onClick={remove}>ลบกลุ่มนี้</button>}
          {error && <small className="group-teacher-error">{error}</small>}
        </div>
      )}
    </div>
  );
}
