"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { useUser } from "@/components/session";
import {
  api, EVAL_STATUS_LABEL, EXAM_LABEL, score, type CourseSummary, type ExamBoard, type ExamGroup, type ExamKind,
  type Person,
} from "@/lib/api";

export default function Page() {
  return <Suspense><Board /></Suspense>;
}

function Board() {
  const { kind } = useParams<{ kind: ExamKind }>();
  const params = useSearchParams();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [error, setError] = useState("");
  const courseId = params.get("course") ?? courses?.[0]?.id;
  const room = params.get("room");
  const valid = kind === "midterm" || kind === "final";

  useEffect(() => { api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)); }, []);
  const load = useCallback(() => {
    if (courseId && valid) api<ExamBoard>(`/courses/${courseId}/exams/${kind}`).then(setBoard).catch((e) => setError(e.message));
  }, [courseId, kind, valid]);
  useEffect(() => { load(); }, [load]);

  if (!valid) return <p className="login-error">ไม่พบหน้านี้</p>;
  const groups = board?.groups.filter((g) => !room || sameRoom(g.cohort, room)) ?? [];
  const mine = groups.filter((g) => g.i_am_committee);
  const roomHref = (r: string | null) => `/instructor/exams/${kind}?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  return (
    <div className="course-workspace midterm-workspace">
      <section className="course-sheet-heading">
        <div>
          <p className="card-label">{kind === "midterm" ? "MIDTERM EXAMINATION" : "FINAL EXAMINATION"}</p>
          <h2>{EXAM_LABEL[kind]}</h2>
          <p>{kind === "midterm"
            ? "กำหนดกรรมการสอบของแต่ละกลุ่ม (ต้องไม่ใช่อาจารย์ประจำกลุ่ม) กรรมการแต่ละคนให้คะแนนตามแบบประเมิน 100 คะแนนแยกกัน"
            : "นักศึกษาสอนเป็นคู่ตามที่เลือกกันเอง อาจารย์บันทึกหมายเลขคู่ · กรรมการให้คะแนนแต่ละคนตามแบบประเมิน 100 คะแนน"}</p>
        </div>
        {courses && courses.length > 1 && (
          <div className="course-sheet-actions">
            <select value={courseId} onChange={(e) => router.push(`/instructor/exams/${kind}?course=${e.target.value}`)} aria-label="รายวิชา">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name} · {c.semester}/{c.academic_year}</option>)}
            </select>
          </div>
        )}
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick={`ดู${EXAM_LABEL[kind]}`} />
      {error && <div className="login-error" role="alert">{error}</div>}
      {courses?.length === 0 && <p className="muted">ยังไม่มีรายวิชา</p>}
      {board === null && courseId && !error && <p className="muted">กำลังโหลด…</p>}
      {board && room && (
        <>
          <section className="midterm-summary">
            <span>กลุ่ม <strong>{groups.length}</strong></span>
            <span>นักศึกษา <strong>{groups.reduce((n, g) => n + g.students.length, 0)} คน</strong></span>
            <span>กลุ่มที่คุณเป็นกรรมการ <strong>{mine.length}</strong></span>
          </section>
          <section className="midterm-group-grid">
            {groups.length === 0 && <p className="muted">ห้องนี้ยังไม่มีกลุ่ม</p>}
            {groups.map((g) => <GroupCard key={g.group_id} kind={kind} group={g} instructors={board.instructors} onChanged={load} />)}
          </section>
        </>
      )}
    </div>
  );
}

function GroupCard({ kind, group, instructors, onChanged }: { kind: ExamKind; group: ExamGroup; instructors: Person[]; onChanged: () => void }) {
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>(group.committee.map((p) => p.id));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const candidates = instructors.filter((p) => p.id !== group.instructor?.id);

  async function saveCommittee() {
    setPending(true);
    setError("");
    try {
      await api(`/groups/${group.group_id}/committee/${kind}`, { method: "PUT", json: { instructor_ids: picked } });
      setEditing(false);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function setTeam(enrollmentId: string, value: string) {
    setError("");
    try {
      await api(`/enrollments/${enrollmentId}/final-team`, { method: "PUT", json: { team: value ? Number(value) : null } });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const teams = new Map<number, number>();
  for (const s of group.students) if (s.final_team) teams.set(s.final_team, (teams.get(s.final_team) ?? 0) + 1);

  return (
    <article className="midterm-group-card">
      <header>
        <div>
          <p className="card-label">{group.cohort}</p>
          <h3>กลุ่มที่ {group.number}{group.room ? ` · ห้อง ${group.room}` : ""}</h3>
          <span>{group.schedule ?? "ยังไม่ระบุวันเวลา"} · อาจารย์ประจำกลุ่ม: {group.instructor?.full_name ?? "ยังไม่กำหนด"}</span>
        </div>
        <b className={group.committee.length ? "committee-ready" : "committee-incomplete"}>
          {group.committee.length ? `กรรมการ ${group.committee.length} คน` : "ยังไม่มีกรรมการ"}
        </b>
      </header>

      <section className="committee-panel">
        <h4>กรรมการสอบ</h4>
        {error && <p className="feedback-dialog-error" role="alert">{error}</p>}
        {!editing && (
          <div className="committee-list">
            {group.committee.map((p) => <span key={p.id} className={p.id === user.id ? "committee-chip is-me" : "committee-chip"}>{p.full_name}{p.id === user.id ? " (คุณ)" : ""}</span>)}
            {group.committee.length === 0 && <span className="muted">ยังไม่มอบหมาย</span>}
            <button type="button" className="secondary" onClick={() => { setPicked(group.committee.map((p) => p.id)); setEditing(true); }}>แก้ไขกรรมการ</button>
          </div>
        )}
        {editing && (
          <div className="committee-editor">
            {candidates.map((p) => (
              <label key={p.id}>
                <input type="checkbox" checked={picked.includes(p.id)} disabled={pending}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
                {p.full_name}
              </label>
            ))}
            {group.instructor && <small className="muted">{group.instructor.full_name} เป็นอาจารย์ประจำกลุ่ม จึงไม่อยู่ในรายชื่อ</small>}
            <div className="feedback-dialog-actions">
              <button type="button" onClick={() => setEditing(false)} disabled={pending}>ยกเลิก</button>
              <button type="button" onClick={saveCommittee} disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกกรรมการ"}</button>
            </div>
          </div>
        )}
      </section>

      <div className="course-table-wrap"><table>
        <thead><tr>
          <th>ลำดับ</th><th>รหัสนักศึกษา</th><th>ชื่อ–นามสกุล</th>
          {kind === "final" && <th>คู่ที่</th>}
          <th>ส่งผลแล้ว</th>
          {group.i_am_committee && <th>การประเมินของคุณ</th>}
        </tr></thead>
        <tbody>
          {group.students.length === 0 && <tr><td className="sheet-empty-cell" colSpan={6}>ยังไม่มีนักศึกษาในกลุ่มนี้</td></tr>}
          {group.students.map((s) => (
            <tr key={s.enrollment_id}>
              <td>{s.seq}</td>
              <td>{s.student_number ?? "—"}</td>
              <td>{s.full_name}</td>
              {kind === "final" && <td>
                <input className="team-input" type="number" min={1} max={99} defaultValue={s.final_team ?? ""} aria-label={`คู่ของ ${s.full_name}`}
                  onBlur={(e) => { if (e.target.value !== String(s.final_team ?? "")) setTeam(s.enrollment_id, e.target.value); }} />
                {s.final_team && teams.get(s.final_team) === 1 && <small className="team-alone">ยังไม่มีคู่</small>}
              </td>}
              <td>{s.submitted_count} / {group.committee.length}</td>
              {group.i_am_committee && <td>
                <Link className={s.my_status === "submitted" ? "eval-link is-done" : "eval-link"} href={`/instructor/exams/${kind}/${s.enrollment_id}`}>
                  {s.my_status ? `${EVAL_STATUS_LABEL[s.my_status]} · ${score(s.my_total)}/100` : "ประเมิน →"}
                </Link>
              </td>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </article>
  );
}
