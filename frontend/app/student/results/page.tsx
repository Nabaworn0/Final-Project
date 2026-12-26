"use client";

import { useEffect, useState } from "react";
import { CriteriaChart } from "@/components/criteria-chart";
import {
  api, courseLabel, EXAM_COLOR, EXAM_LABEL, loadRubrics, score, thaiDate, type Evaluation, type ExamResult, type MyWeeklyFeedback, type Rubric,
} from "@/lib/api";

export default function Page() {
  const [results, setResults] = useState<ExamResult[] | null>(null);
  const [weekly, setWeekly] = useState<MyWeeklyFeedback[] | null>(null);
  const [rubrics, setRubrics] = useState<Record<string, Rubric> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api<ExamResult[]>("/me/exam-results"), api<MyWeeklyFeedback[]>("/me/weekly-feedback")])
      .then(async ([r, w]) => { setRubrics(await loadRubrics(r.flatMap((x) => x.evaluations.map((e) => e.rubric_id)))); setResults(r); setWeekly(w); })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="login-error" role="alert">{error}</div>;
  if (!results || !weekly || !rubrics) return <p className="muted">กำลังโหลด…</p>;
  const feedback = weekly.flatMap((c) => c.feedback.map((f) => ({ ...f, course: c.course })));

  return (
    <div className="course-workspace results-page">

      {results.length === 0 && <section className="system-card"><p className="muted">ยังไม่มีผลสอบ ผลจะขึ้นเมื่อกรรมการส่งผลการประเมิน</p></section>}
      {[...new Set(results.map((r) => r.enrollment_id))].map((id) => <ExamChart key={id} exams={results.filter((r) => r.enrollment_id === id)} rubrics={rubrics} />)}
      {results.map((r) => <ExamCard key={`${r.enrollment_id}-${r.kind}`} result={r} rubrics={rubrics} />)}

      <section className="system-card weekly-mine">
        <h3>Feedback ซ้อมสอนรายสัปดาห์</h3>
        {feedback.length === 0 && <p className="muted">ยังไม่มี Feedback</p>}
        <div className="weekly-history">
          {feedback.map((f) => (
            <article key={f.id}>
              <header><strong>สัปดาห์ที่ {f.week}</strong><span>{f.instructor.full_name} · {thaiDate(f.updated_at)}</span></header>
              <p>{f.comment}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Midterm beside final for one course, point by point. */
function ExamChart({ exams, rubrics }: { exams: ExamResult[]; rubrics: Record<string, Rubric> }) {
  const mid = exams.find((r) => r.kind === "midterm");
  const fin = exams.find((r) => r.kind === "final");
  // the chart follows the latest exam's form; an exam scored on another version is left out
  const rubric = rubrics[(fin ?? mid)!.evaluations[0].rubric_id];
  const values = (r?: ExamResult) => rubric.criteria.map((_, i) => (r?.evaluations[0].rubric_id === rubric.id ? r.average_criteria[i]?.score ?? null : null));
  return (
    <section className="system-card exam-chart">
      <p className="card-label">{courseLabel(exams[0])}</p>
      <CriteriaChart
        caption="คะแนนรายจุดประเมิน (ร้อยละของคะแนนเต็มแต่ละข้อ)"
        criteria={rubric.criteria}
        series={[
          { key: "midterm", label: EXAM_LABEL.midterm, color: EXAM_COLOR.midterm, values: values(mid) },
          { key: "final", label: EXAM_LABEL.final, color: EXAM_COLOR.final, values: values(fin) },
        ]}
      />
    </section>
  );
}

function ExamCard({ result, rubrics }: { result: ExamResult; rubrics: Record<string, Rubric> }) {
  const [open, setOpen] = useState<string | null>(null);
  // the table follows the first evaluator's form; one scored on another version shows its total only
  const rubric = rubrics[result.evaluations[0].rubric_id];
  const onForm = (e: Evaluation) => e.rubric_id === rubric.id;
  const shown = result.evaluations.find((e) => e.id === open) ?? null;
  return (
    <section className="system-card exam-result">
      <header className="exam-result-head">
        <div><p className="card-label">{courseLabel(result)}</p><h3>{EXAM_LABEL[result.kind]}</h3></div>
        <div className="exam-average"><strong>{score(result.average_total)}</strong><span>/ 100</span><small>เฉลี่ยจากกรรมการ {result.evaluations.length} คน</small></div>
      </header>
      <div className="course-table-wrap"><table className="result-table">
        <thead><tr>
          <th>จุดประเมิน</th><th>เต็ม</th>
          {result.evaluations.map((e) => <th key={e.id} className="col-evaluator">{e.evaluator.full_name}</th>)}
          <th>เฉลี่ย</th>
        </tr></thead>
        <tbody>
          {rubric.criteria.map((c, n) => (
            <tr key={c.number}>
              <td>{c.number}. {c.title}</td>
              <td>{c.max_score}</td>
              {result.evaluations.map((e) => <td key={e.id} className="col-evaluator">{onForm(e) ? score(e.criteria[n]?.score) : "–"}</td>)}
              <td><b>{score(result.average_criteria[n]?.score)}</b></td>
            </tr>
          ))}
          <tr className="result-total">
            <td>รวม</td><td>100</td>
            {result.evaluations.map((e) => <td key={e.id} className="col-evaluator">{score(e.total)}</td>)}
            <td><b>{score(result.average_total)}</b></td>
          </tr>
        </tbody>
      </table></div>
      {result.evaluations.some((e) => !onForm(e)) && (
        <p className="muted">กรรมการบางคนใช้แบบประเมินอีกฉบับ ตารางนี้แสดงเฉพาะคะแนนรวมของท่าน ดูรายข้อได้จากปุ่มด้านล่าง</p>
      )}
      <p className="muted mobile-only">คะแนนของกรรมการแต่ละคน กดดูที่ปุ่มด้านล่าง</p>
      <div className="exam-evaluators">
        {result.evaluations.map((e) => (
          <button key={e.id} type="button" className={open === e.id ? "is-on" : ""} onClick={() => setOpen(open === e.id ? null : e.id)}>
            ดูรายข้อและความคิดเห็นของ {e.evaluator.full_name}
          </button>
        ))}
      </div>
      {shown && <EvaluationDetail evaluation={shown} rubric={rubrics[shown.rubric_id]} />}
    </section>
  );
}

function EvaluationDetail({ evaluation, rubric }: { evaluation: Evaluation; rubric: Rubric }) {
  return (
    <div className="eval-detail">
      <p className="muted">
        {evaluation.subject && <>วิชา {evaluation.subject} · </>}
        {evaluation.topic && <>เรื่อง {evaluation.topic} · </>}
        {evaluation.taught_on && <>สอนวันที่ {new Date(evaluation.taught_on).toLocaleDateString("th-TH", { dateStyle: "medium" })} · </>}
        ส่งผลเมื่อ {evaluation.submitted_at ? thaiDate(evaluation.submitted_at) : "–"}
      </p>
      {evaluation.comment && <blockquote>{evaluation.comment}</blockquote>}
      {rubric.criteria.map((c, n) => (
        <div key={c.number} className="eval-detail-crit">
          <h4>{c.number}. {c.title} <span>{score(evaluation.criteria[n]?.score)} / {c.max_score}</span></h4>
          <ul>{c.items.map((i) => <li key={i.id}><span>{i.code} {i.title}</span><b>{score(evaluation.scores[i.id])} / {i.max_score}</b></li>)}</ul>
          {evaluation.criterion_comments[String(c.number)] && <p className="crit-note">{evaluation.criterion_comments[String(c.number)]}</p>}
        </div>
      ))}
    </div>
  );
}
