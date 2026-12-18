"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import {
  api, EXAM_LABEL, score, type ComparedStudent, type CourseSummary, type EvaluatorComparison, type ExamKind,
  type Rubric,
} from "@/lib/api";

export default function Page() {
  return <Suspense><Comparison /></Suspense>;
}

const BAR = "#257de0";

function Comparison() {
  const params = useSearchParams();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [data, setData] = useState<EvaluatorComparison | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const courseId = params.get("course") ?? courses?.[0]?.id;
  const kind: ExamKind = params.get("kind") === "final" ? "final" : "midterm";
  const room = params.get("room");

  useEffect(() => {
    api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (courseId) api<EvaluatorComparison>(`/courses/${courseId}/evaluator-comparison/${kind}`)
      .then(async (d) => { setRubric(await api<Rubric>(`/rubrics/${d.rubric_id}`)); setData(d); })
      .catch((e) => setError(e.message));
  }, [courseId, kind]);

  const roomHref = (r: string | null, k: ExamKind = kind) =>
    `/instructor/evaluator-comparison?course=${courseId}&kind=${k}${r ? `&room=${encodeURIComponent(r)}` : ""}`;
  const go = (next: { course?: string; kind?: ExamKind }) => {
    setData(null);
    router.push(next.course ? `/instructor/evaluator-comparison?course=${next.course}&kind=${kind}` : roomHref(room, next.kind));
  };
  const students = data?.students.filter((s) => !room || sameRoom(s.cohort, room)) ?? [];
  const flagged = students.filter((s) => s.flagged);
  const rows = onlyFlagged ? flagged : students;
  const maxDiff = Math.max(5, ...(data?.evaluators.map((e) => Math.abs(e.mean_difference ?? 0)) ?? []));

  return (
    <div className="course-workspace dashboard-page">
      <section className="course-sheet-heading">
        <div>
          <h2>เปรียบเทียบคะแนนระหว่างกรรมการ</h2>
          <p>เทียบคะแนนที่กรรมการแต่ละคนให้นักศึกษาคนเดียวกัน (เฉพาะผลที่ส่งแล้ว) เพื่อดูความสอดคล้องของการประเมิน</p>
        </div>
        <div className="course-sheet-actions">
          <div className="segmented" role="group" aria-label="ครั้งสอบ">
            {(["midterm", "final"] as const).map((k) => <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? "is-on" : ""} onClick={() => go({ kind: k })}>{EXAM_LABEL[k]}</button>)}
          </div>
          {courses && courses.length > 1 && (
            <select value={courseId} onChange={(e) => go({ course: e.target.value })} aria-label="รายวิชา">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name} · {c.semester}/{c.academic_year}</option>)}
            </select>
          )}
        </div>
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={(r) => roomHref(r)} pick="เทียบคะแนนกรรมการ" />
      {error && <div className="login-error" role="alert">{error}</div>}
      {!data && courseId && !error && <p className="muted">กำลังโหลด…</p>}

      {data && rubric && room && (
        <>
          <section className="stat-tiles">
            <div><span>นักศึกษาที่มีผล</span><strong>{students.length}</strong><small>มีกรรมการ ≥ 2 คน {students.filter((s) => s.scores.length > 1).length} คน</small></div>
            <div><span>คะแนนต่างกันมาก</span><strong>{flagged.length}</strong><small>⚠ ต่างกันตั้งแต่ {data.threshold} คะแนน</small></div>
            <div><span>ส่วนต่างเฉลี่ย</span><strong>{score(avgOf(students.filter((s) => s.spread !== null).map((s) => s.spread!)))}</strong><small>คะแนน (สูงสุด − ต่ำสุด ต่อคน)</small></div>
            <div><span>กรรมการ</span><strong>{data.evaluators.length}</strong><small>คนที่ส่งผลแล้ว</small></div>
          </section>

          <section className="system-card">
            <h3>แนวโน้มการให้คะแนนของกรรมการ{room && <small className="muted"> · ทั้งรายวิชา</small>}</h3>
            <p className="muted">ค่าเฉลี่ยที่กรรมการให้สูงหรือต่ำกว่าค่าเฉลี่ยของนักศึกษาคนเดียวกัน (นับเฉพาะนักศึกษาที่มีกรรมการ 2 คนขึ้นไป) · 0 = ให้คะแนนใกล้เคียงกรรมการคนอื่น</p>
            {data.evaluators.length === 0 && <p className="muted">ยังไม่มีผลที่ส่งแล้ว</p>}
            <div className="tendency-list">
              {data.evaluators.map((e) => {
                const d = e.mean_difference;
                const width = d === null ? 0 : (Math.abs(d) / maxDiff) * 50;
                return (
                  <div className="tendency-row" key={e.evaluator.id} title={`${e.evaluator.full_name}: ${d === null ? "ยังเทียบไม่ได้" : `${d > 0 ? "สูงกว่า" : "ต่ำกว่า"}ค่าเฉลี่ย ${score(Math.abs(d))} คะแนน`} · ประเมิน ${e.evaluated} คน`}>
                    <span className="tendency-name">{e.evaluator.full_name}<small>ประเมิน {e.evaluated} คน · เฉลี่ย {score(e.mean_total)}</small></span>
                    <div className="tendency-track">
                      <i className="tendency-zero" />
                      {d !== null && <span className={d >= 0 ? "tendency-bar is-up" : "tendency-bar"} style={{ width: `${width}%`, background: BAR }} />}
                    </div>
                    <b>{d === null ? "–" : `${d > 0 ? "+" : ""}${score(d)}`}</b>
                  </div>
                );
              })}
            </div>
            {data.evaluators.length > 0 && <div className="tendency-scale" aria-hidden="true"><span /><div><span>◀ ให้ต่ำกว่ากรรมการคนอื่น</span><span>0</span><span>ให้สูงกว่ากรรมการคนอื่น ▶</span></div><span /></div>}
          </section>

          <section className="system-card">
            <div className="list-heading-row">
              <div><h3>รายนักศึกษา</h3></div>
              <label className="check-inline"><input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> แสดงเฉพาะที่ต่างกันมาก</label>
            </div>
            <div className="course-table-wrap"><table className="result-table compare-table">
              <thead><tr><th>กลุ่ม</th><th>ชื่อ–นามสกุล</th><th>คะแนนจากกรรมการ</th><th>เฉลี่ย</th><th>ส่วนต่าง</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="muted">ไม่มีข้อมูล</td></tr>}
                {rows.map((s) => <StudentRow key={s.enrollment_id} s={s} rubric={rubric}
                  open={open === s.enrollment_id} toggle={() => setOpen(open === s.enrollment_id ? null : s.enrollment_id)} />)}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </div>
  );
}

function avgOf(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function StudentRow({ s, rubric, open, toggle }: { s: ComparedStudent; rubric: Rubric; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className={s.flagged ? "is-flagged" : ""}>
        <td>{s.cohort} · {s.group_number ?? "–"}</td>
        <td><button type="button" className="link-button" aria-expanded={open} onClick={toggle}>{s.full_name}</button><small className="muted"> {s.student_number}</small></td>
        <td><span className="score-chips">{s.scores.map((x) => <span key={x.evaluator.id} title={x.evaluator.full_name}>{x.evaluator.full_name.split(" ").slice(-1)[0]} <b>{score(x.total)}</b></span>)}</span></td>
        <td><b>{score(s.average)}</b></td>
        <td>{s.spread === null ? <span className="muted">กรรมการ 1 คน</span>
          : s.flagged ? <span className="flag-warn">⚠ ต่าง {score(s.spread)}</span> : <span>{score(s.spread)}</span>}</td>
      </tr>
      {open && (
        <tr className="progress-detail"><td colSpan={5}>
          <div className="course-table-wrap"><table className="result-table compare-detail">
            <thead><tr><th>จุดประเมิน</th><th>เต็ม</th>{s.scores.map((x) => <th key={x.evaluator.id}>{x.evaluator.full_name}</th>)}<th>ส่วนต่าง</th></tr></thead>
            <tbody>
              {rubric.criteria.map((c, i) => {
                const values = s.scores.map((x) => x.criteria[i]?.score ?? 0);
                const diff = Math.max(...values) - Math.min(...values);
                return (
                  <tr key={c.number}><td>{c.number}. {c.title}</td><td>{c.max_score}</td>
                    {values.map((v, n) => <td key={n}>{score(v)}</td>)}
                    <td>{s.scores.length > 1 ? score(diff) : "–"}</td></tr>
                );
              })}
              <tr className="result-total"><td>รวม</td><td>100</td>{s.scores.map((x) => <td key={x.evaluator.id}>{score(x.total)}</td>)}<td>{score(s.spread)}</td></tr>
            </tbody>
          </table></div>
        </td></tr>
      )}
    </>
  );
}
