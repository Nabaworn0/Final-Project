"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { CourseCards, CourseWait, useCourseChoice } from "@/components/course-cards";
import { useUser } from "@/components/session";
import {
  api, EVAL_STATUS_LABEL, EXAM_LABEL, score, type ExamBoard, type ExamGroup, type ExamKind,
  type Person,
} from "@/lib/api";

export default function Page() {
  return <Suspense><Board /></Suspense>;
}

function Board() {
  const { kind } = useParams<{ kind: ExamKind }>();
  const params = useSearchParams();
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [error, setError] = useState("");
  const choice = useCourseChoice();
  const courseId = choice.courseId;
  const room = params.get("room");
  const valid = kind === "midterm" || kind === "final";

  const load = useCallback(() => {
    if (courseId && valid) api<ExamBoard>(`/courses/${courseId}/exams/${kind}`).then(setBoard).catch((e) => setError(e.message));
  }, [courseId, kind, valid]);
  useEffect(() => { load(); }, [load]);

  if (!valid) return <p className="login-error">ไม่พบหน้านี้</p>;
  const groups = board?.groups.filter((g) => !room || sameRoom(g.cohort, room)) ?? [];
  const mine = groups.filter((g) => g.i_am_committee);
  const roomHref = (r: string | null) => `/instructor/exams/${kind}?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  if (choice.picking) return <div className="course-workspace"><CourseCards hrefFor={(id) => `/instructor/exams/${kind}?course=${id}`} /></div>;
  if (!courseId) return <CourseWait error={choice.error} />;

  return (
    <div className="course-workspace midterm-workspace">
      <section className="course-sheet-heading">
        
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick={`ดู${EXAM_LABEL[kind]}`} />
      {error && <div className="login-error" role="alert">{error}</div>}
      {board === null && courseId && !error && <p className="muted">กำลังโหลด…</p>}
      {board && room && (
        <>
          <section className="midterm-summary">
            <span>กลุ่ม <strong>{groups.length}</strong></span>
            <span>นักศึกษา <strong>{groups.reduce((n, g) => n + g.students.length, 0)} คน</strong></span>
            <span>กลุ่มที่คุณเป็นกรรมการ <strong>{mine.length}</strong></span>
          </section>
          <section className="midterm-group-grid">
            {groups.length === 0 && <p className="exam-hint">ห้องนี้ยังไม่มีกลุ่ม จึงยังให้คะแนนไม่ได้ · แบ่งกลุ่มนักศึกษาก่อนที่เมนู <Link href={`/instructor/students?course=${courseId}&room=${encodeURIComponent(room)}`}>จัดกลุ่ม</Link></p>}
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

  // why there is no "ประเมิน" button here
  const whyNot = user.role !== "instructor" || group.i_am_committee ? null
    : group.instructor?.id === user.id
      ? <>คุณเป็นอาจารย์ประจำกลุ่มนี้ จึงให้คะแนนสอบกลุ่มนี้ไม่ได้ ต้องให้อาจารย์ท่านอื่นเป็นกรรมการ · ส่วน Feedback เขียนได้ที่เมนู <Link href="/instructor/weekly">ซ้อมสอนรายสัปดาห์</Link></>
      : <>คุณยังไม่ได้เป็นกรรมการ{EXAM_LABEL[kind]}ของกลุ่มนี้ จึงยังไม่มีปุ่มประเมิน · กด “แก้ไขกรรมการ” แล้วเลือกชื่อของคุณ</>;

  const teams = new Map<number, number>();
  for (const s of group.students) if (s.final_team) teams.set(s.final_team, (teams.get(s.final_team) ?? 0) + 1);

  return (
    <article className="midterm-group-card">
      <header>
        <div>
          <h3>กลุ่มที่ {group.number}</h3>
          <span>อาจารย์ประจำกลุ่ม: {group.instructor?.full_name ?? "ยังไม่กำหนด"}</span>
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
        {!editing && whyNot && <p className="exam-hint">{whyNot}</p>}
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
              <td>
                {s.submitted_count - s.former_count} / {group.committee.length}
                {s.former_count > 0 && <small className="former-note">+ {s.former_count} จากกรรมการเดิม</small>}
              </td>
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
