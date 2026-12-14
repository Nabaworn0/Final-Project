"use client";

import { useEffect, useState } from "react";
import {
  api, EXAM_LABEL, loadRubrics, score, thaiDate, type Evaluation, type ExamResult, type MyWeeklyFeedback, type Rubric,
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
      <section className="course-sheet-heading">
        <div>
          <h2>ผลการประเมินของฉัน</h2>
          <p>คะแนนสอบกลางภาค/ปลายภาคจากกรรมการแต่ละคน ค่าเฉลี่ย และ Feedback รายสัปดาห์จากอาจารย์ประจำกลุ่ม</p>
        </div>
      </section>

      {results.length === 0 && <section className="system-card"><p className="muted">ยังไม่มีผลสอบ ผลจะขึ้นเมื่อกรรมการส่งผลการประเมิน</p></section>}
      {results.map((r) => <ExamCard key={`${r.course}-${r.cohort}-${r.kind}`} result={r} rubrics={rubrics} />)}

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

function ExamCard({ result, rubrics }: { result: ExamResult; rubrics: Record<string, Rubric> }) {
  const [open, setOpen] = useState<string | null>(null);
  // the table follows the first evaluator's form; one scored on another version shows its total only
  const rubric = rubrics[result.evaluations[0].rubric_id];
  const onForm = (e: Evaluation) => e.rubric_id === rubric.id;
  const shown = result.evaluations.find((e) => e.id === open) ?? null;
  return (
    <section className="system-card exam-result">
      <header className="exam-result-head">
        <div><p className="card-label">{result.course} · {result.cohort}</p><h3>{EXAM_LABEL[result.kind]}</h3></div>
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
