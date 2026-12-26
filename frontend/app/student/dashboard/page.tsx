"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CriteriaChart } from "@/components/criteria-chart";
import { HeroScene } from "@/components/hero-scene";
import { useUser } from "@/components/session";
import {
  api, courseLabel, EXAM_COLOR, EXAM_LABEL, loadRubrics, score, thaiDate, type ExamResult, type MyExam, type MyWeeklyFeedback, type Rubric,
} from "@/lib/api";

export default function StudentDashboard() {
  const user = useUser();
  const [results, setResults] = useState<ExamResult[] | null>(null);
  const [weekly, setWeekly] = useState<MyWeeklyFeedback[] | null>(null);
  const [rubrics, setRubrics] = useState<Record<string, Rubric> | null>(null);
  const [active, setActive] = useState<Rubric | null>(null);
  const [asking, setAsking] = useState<string[]>([]);
  const [toFill, setToFill] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api<ExamResult[]>("/me/exam-results"), api<MyWeeklyFeedback[]>("/me/weekly-feedback"), api<Rubric>("/rubrics/active")])
      .then(async ([r, w, rb]) => { setRubrics(await loadRubrics(r.map((x) => x.evaluations[0].rubric_id))); setResults(r); setWeekly(w); setActive(rb); })
      .catch((e) => setError(e.message));
    api<MyExam[]>("/me/exams").then((l) => {
      setAsking(l.flatMap((x) => x.incoming.map((p) => p.full_name)));
      setToFill([...new Set(l.flatMap((x) => x.entries.filter((e) => e.can_edit && !e.topic).map((e) => EXAM_LABEL[e.kind])))]);
    }).catch(() => {});
  }, []);

  if (error) return <div className="login-error" role="alert">{error}</div>;
  if (!results || !weekly || !rubrics || !active) return <p className="muted">กำลังโหลด…</p>;

  return (
    <div className="course-workspace dashboard-page">
      <section className="hero">
        <div>
          <h2>สวัสดี {user.full_name}</h2>
          <p>พัฒนาการจากคะแนนสอบกลางภาค–ปลายภาค และ Feedback รายสัปดาห์จากอาจารย์ประจำกลุ่ม</p>
          <Link className="eval-link" href="/student/results">ดูผลประเมินละเอียด →</Link>
        </div>
        <HeroScene />
      </section>

      {toFill.length > 0 && <p className="exam-hint">{toFill.join(" และ ")}เปิดให้กรอกวิชาและเรื่องที่จะสอนแล้ว · <Link href="/student/exams">ไปกรอก</Link></p>}
      {asking.length > 0 && <p className="exam-hint">{asking.join(", ")} ขอจับคู่สอบปลายภาคกับคุณ · <Link href="/student/exams">ตอบคำขอ</Link></p>}
      {weekly.length === 0 && <section className="system-card"><p className="muted">ยังไม่ได้อยู่ในรายวิชาใด</p></section>}
      {weekly.map((course) => {
        const exams = results.filter((r) => r.enrollment_id === course.enrollment_id);
        const mid = exams.find((r) => r.kind === "midterm");
        const fin = exams.find((r) => r.kind === "final");
        // the chart follows the latest exam's form; an exam scored on another version shows totals only
        const rubric = rubrics[(fin ?? mid)?.evaluations[0].rubric_id ?? ""] ?? active;
        const on = (r?: ExamResult) => (r && r.evaluations[0].rubric_id === rubric.id ? r : undefined);
        const change = mid?.average_total != null && fin?.average_total != null ? fin.average_total - mid.average_total : null;
        const weeks = [...new Set(course.feedback.map((f) => f.week))].sort((a, b) => a - b);
        return (
          <div key={course.enrollment_id} className="dashboard-course">
            <h3 className="dashboard-course-title">{courseLabel(course)}</h3>
            <section className="stat-tiles">
              <div><span>{EXAM_LABEL.midterm}</span><strong>{mid ? score(mid.average_total) : "–"}</strong><small>{mid ? `เฉลี่ยจากกรรมการ ${mid.evaluations.length} คน` : "ยังไม่มีผล"}</small></div>
              <div><span>{EXAM_LABEL.final}</span><strong>{fin ? score(fin.average_total) : "–"}</strong><small>{fin ? `เฉลี่ยจากกรรมการ ${fin.evaluations.length} คน` : "ยังไม่มีผล"}</small></div>
              <div><span>เปลี่ยนแปลง</span><strong>{change === null ? "–" : `${change > 0 ? "+" : ""}${score(change)}`}</strong><small>{change === null ? "ต้องมีผลทั้งสองครั้ง" : change >= 0 ? "▲ ปลายภาคสูงกว่ากลางภาค" : "▼ ปลายภาคต่ำกว่ากลางภาค"}</small></div>
              <div><span>Feedback รายสัปดาห์</span><strong>{weeks.length}</strong><small>{weeks.length ? `สัปดาห์ ${weeks.join(", ")}` : "ยังไม่มี"}</small></div>
            </section>

            <section className="system-card">
              <CriteriaChart
                caption="คะแนนรายจุดประเมิน (ร้อยละของคะแนนเต็มแต่ละข้อ)"
                criteria={rubric.criteria}
                series={[
                  { key: "midterm", label: EXAM_LABEL.midterm, color: EXAM_COLOR.midterm, values: rubric.criteria.map((_, i) => on(mid)?.average_criteria[i]?.score ?? null) },
                  { key: "final", label: EXAM_LABEL.final, color: EXAM_COLOR.final, values: rubric.criteria.map((_, i) => on(fin)?.average_criteria[i]?.score ?? null) },
                ]}
              />
              {mid && <Focus label="ควรพัฒนา" items={weakest(rubric, (fin ?? mid).average_criteria)} />}
            </section>

            <section className="system-card weekly-mine">
              <h3>Feedback ล่าสุด</h3>
              {course.feedback.length === 0 && <p className="muted">ยังไม่มี Feedback</p>}
              <div className="weekly-history">
                {course.feedback.slice(0, 3).map((f) => (
                  <article key={f.id}>
                    <header><strong>สัปดาห์ที่ {f.week}</strong><span>{f.instructor.full_name} · {thaiDate(f.updated_at)}</span></header>
                    <p>{f.comment}</p>
                  </article>
                ))}
              </div>
              {course.feedback.length > 3 && <Link className="back-link" href="/student/results">ดูทั้งหมด {course.feedback.length} รายการ →</Link>}
            </section>
          </div>
        );
      })}
    </div>
  );
}

/** The three rubric points with the lowest share of their maximum. */
function weakest(rubric: Rubric, criteria: { score: number | null; max_score: number }[]) {
  return rubric.criteria
    .map((c, i) => ({ c, ratio: criteria[i]?.score == null ? null : criteria[i].score! / c.max_score }))
    .filter((x) => x.ratio !== null && x.ratio < 1)
    .sort((a, b) => a.ratio! - b.ratio!)
    .slice(0, 3);
}

function Focus({ label, items }: { label: string; items: ReturnType<typeof weakest> }) {
  if (!items.length) return null;
  return (
    <div className="focus-list">
      <strong>{label} (คะแนนต่ำสุดเทียบกับคะแนนเต็ม จากผลสอบล่าสุด)</strong>
      <ul>{items.map(({ c, ratio }) => <li key={c.number}>{c.number}. {c.title} <span>{Math.round(ratio! * 100)}%</span></li>)}</ul>
    </div>
  );
}
