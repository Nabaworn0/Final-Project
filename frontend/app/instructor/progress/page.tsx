"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { CriteriaChart } from "@/components/criteria-chart";
import {
  api, EXAM_COLOR, EXAM_LABEL, score, thaiDate, type CourseProgress, type CourseSummary, type ExamSummary,
  type ProgressStudent, type Rubric,
} from "@/lib/api";

export default function Page() {
  return <Suspense><Progress /></Suspense>;
}

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function criteriaAverage(rubric: Rubric, rows: ExamSummary[]) {
  return rubric.criteria.map((_, i) => avg(rows.map((r) => r.criteria[i]?.score).filter((v): v is number => v != null)));
}

function Progress() {
  const params = useSearchParams();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [progress, setProgress] = useState<CourseProgress | null>(null);
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [group, setGroup] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const courseId = params.get("course") ?? courses?.[0]?.id;
  const room = params.get("room");

  useEffect(() => {
    api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (courseId) api<CourseProgress>(`/courses/${courseId}/progress`)
      .then(async (p) => { setRubric(await api<Rubric>(`/rubrics/${p.rubric_id}`)); setProgress(p); })
      .catch((e) => setError(e.message));
  }, [courseId]);

  const groupOf = (s: ProgressStudent) => (room ? "" : `${s.cohort} · `) + `กลุ่ม ${s.group_number ?? "–"}`;
  const inRoom = useMemo(() => (progress?.students ?? []).filter((s) => !room || sameRoom(s.cohort, room)), [progress, room]);
  const groups = [...new Set(inRoom.map(groupOf))];
  const picked = groups.includes(group) ? group : "all";
  const students = inRoom.filter((s) => picked === "all" || groupOf(s) === picked);
  const roomHref = (r: string | null) => `/instructor/progress?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;
  const mids = students.filter((s) => s.midterm.submitted).map((s) => s.midterm);
  const fins = students.filter((s) => s.final.submitted).map((s) => s.final);
  const evaluated = (k: "midterm" | "final") => students.reduce((n, s) => n + s[k].submitted, 0);
  const expected = (k: "midterm" | "final") => students.reduce((n, s) => n + s[k].committee, 0);

  return (
    <div className="course-workspace dashboard-page">
      <section className="course-sheet-heading">
        <div>
          <h2>พัฒนาการและ Feedback</h2>
          <p>ภาพรวมนักศึกษาทุกกลุ่มในรายวิชา: Feedback รายสัปดาห์ คะแนนสอบกลางภาค–ปลายภาค (เฉลี่ยจากกรรมการที่ส่งผลแล้ว)</p>
        </div>
        <div className="course-sheet-actions">
          {courses && courses.length > 1 && (
            <select value={courseId} onChange={(e) => { setProgress(null); setGroup("all"); router.push(`/instructor/progress?course=${e.target.value}`); }} aria-label="รายวิชา">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name} · {c.semester}/{c.academic_year}</option>)}
            </select>
          )}
          {groups.length > 1 && (
            <select value={picked} onChange={(e) => setGroup(e.target.value)} aria-label="กลุ่ม">
              <option value="all">ทุกกลุ่ม</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
        </div>
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick="ดูพัฒนาการ" />
      {error && <div className="login-error" role="alert">{error}</div>}
      {courses?.length === 0 && <p className="muted">ยังไม่มีรายวิชา</p>}
      {!progress && courseId && !error && <p className="muted">กำลังโหลด…</p>}

      {progress && rubric && room && (
        <>
          <section className="stat-tiles">
            <div><span>นักศึกษา</span><strong>{students.length}</strong><small>ได้ Feedback แล้ว {students.filter((s) => s.feedback_weeks.length).length} คน</small></div>
            <div><span>{EXAM_LABEL.midterm} เฉลี่ย</span><strong>{score(avg(mids.map((m) => m.average_total!)))}</strong><small>ส่งผลแล้ว {evaluated("midterm")}/{expected("midterm")} ผลประเมิน</small></div>
            <div><span>{EXAM_LABEL.final} เฉลี่ย</span><strong>{score(avg(fins.map((m) => m.average_total!)))}</strong><small>ส่งผลแล้ว {evaluated("final")}/{expected("final")} ผลประเมิน</small></div>
            <div><span>Feedback เฉลี่ย</span><strong>{score(avg(students.map((s) => s.feedback_weeks.length)))}</strong><small>สัปดาห์ต่อคน</small></div>
          </section>

          <section className="system-card">
            <CriteriaChart
              caption={`คะแนนเฉลี่ยรายจุดประเมินของ${picked !== "all" ? `${room ? `ห้อง ${room} · ` : ""}${picked}` : room ? `ห้อง ${room}` : "ทั้งรายวิชา"} (ร้อยละของคะแนนเต็ม)`}
              criteria={rubric.criteria}
              series={[
                { key: "midterm", label: EXAM_LABEL.midterm, color: EXAM_COLOR.midterm, values: criteriaAverage(rubric, mids) },
                { key: "final", label: EXAM_LABEL.final, color: EXAM_COLOR.final, values: criteriaAverage(rubric, fins) },
              ]}
            />
          </section>

          <section className="system-card">
            <h3>รายนักศึกษา</h3>
            <div className="course-table-wrap"><table className="result-table progress-table">
              <thead><tr>
                <th>กลุ่ม</th><th>ชื่อ–นามสกุล</th><th>Feedback (สัปดาห์)</th>
                <th>{EXAM_LABEL.midterm}</th><th>{EXAM_LABEL.final}</th><th>เปลี่ยนแปลง</th>
              </tr></thead>
              <tbody>
                {students.length === 0 && <tr><td colSpan={6} className="muted">ไม่มีนักศึกษา</td></tr>}
                {students.map((s) => <Row key={s.enrollment_id} s={s} open={open === s.enrollment_id} toggle={() => setOpen(open === s.enrollment_id ? null : s.enrollment_id)} rubric={rubric} />)}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </div>
  );
}

function Exam({ e }: { e: ExamSummary }) {
  if (!e.submitted) return <span className="muted">{e.committee ? `รอผล (0/${e.committee})` : "–"}</span>;
  return <><b>{score(e.average_total)}</b> <small className="muted">({e.submitted}/{e.committee})</small></>;
}

function Row({ s, open, toggle, rubric }: { s: ProgressStudent; open: boolean; toggle: () => void; rubric: Rubric }) {
  const change = s.midterm.average_total != null && s.final.average_total != null ? s.final.average_total - s.midterm.average_total : null;
  return (
    <>
      <tr>
        <td>{s.cohort} · {s.group_number ?? "–"}</td>
        <td><button type="button" className="link-button" aria-expanded={open} onClick={toggle}>{s.full_name}</button><small className="muted"> {s.student_number}</small></td>
        <td>{s.feedback_weeks.length ? s.feedback_weeks.join(", ") : <span className="muted">ยังไม่มี</span>}</td>
        <td><Exam e={s.midterm} /></td>
        <td><Exam e={s.final} /></td>
        <td>{change === null ? "–" : <span className={change >= 0 ? "trend-up" : "trend-down"}>{change >= 0 ? "▲ +" : "▼ "}{score(change)}</span>}</td>
      </tr>
      {open && (
        <tr className="progress-detail"><td colSpan={6}>
          <CriteriaChart
            caption={`${s.full_name} · รายจุดประเมิน`}
            criteria={rubric.criteria}
            series={[
              { key: "midterm", label: EXAM_LABEL.midterm, color: EXAM_COLOR.midterm, values: rubric.criteria.map((_, i) => s.midterm.criteria[i]?.score ?? null) },
              { key: "final", label: EXAM_LABEL.final, color: EXAM_COLOR.final, values: rubric.criteria.map((_, i) => s.final.criteria[i]?.score ?? null) },
            ]}
          />
          {s.latest_feedback
            ? <div className="weekly-history" style={{ padding: 0, marginTop: 12 }}><article><header><strong>Feedback ล่าสุด · สัปดาห์ที่ {s.latest_feedback.week}</strong><span>{s.latest_feedback.instructor.full_name} · {thaiDate(s.latest_feedback.updated_at)}</span></header><p>{s.latest_feedback.comment}</p></article></div>
            : <p className="muted">ยังไม่มี Feedback รายสัปดาห์ (อาจารย์ประจำกลุ่ม: {s.group_instructor ?? "ยังไม่กำหนด"})</p>}
        </td></tr>
      )}
    </>
  );
}
