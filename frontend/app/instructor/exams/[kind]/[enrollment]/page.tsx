"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, EVAL_STATUS_LABEL, EXAM_LABEL, score, thaiDate, type Evaluation, type ExamKind, type Rubric } from "@/lib/api";

const steps = (max: number) => Array.from({ length: max * 2 + 1 }, (_, i) => i / 2);

export default function Page() {
  const { kind, enrollment } = useParams<{ kind: ExamKind; enrollment: string }>();
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [topic, setTopic] = useState("");
  const [taughtOn, setTaughtOn] = useState("");
  const [comment, setComment] = useState("");
  const [dirty, setDirty] = useState(false);
  // counts edits, so a save that returns after the evaluator changed more does not overwrite them
  const edits = useRef(0);
  // the form is read-only while it is being sent: edits then would not be in the sent result
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function apply(e: Evaluation) {
    setEvaluation(e);
    setScores(e.scores);
    setComments(e.criterion_comments);
    setTopic(e.topic ?? "");
    setTaughtOn(e.taught_on ?? "");
    setComment(e.comment ?? "");
    setDirty(false);
  }

  useEffect(() => {
    api<Evaluation>(`/evaluations/${kind}/${enrollment}`)
      .then(async (e) => { setRubric(await api<Rubric>(`/rubrics/${e.rubric_id}`)); apply(e); })
      .catch((e) => setError(e.message));
  }, [kind, enrollment]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const locked = evaluation?.status === "submitted" || sending;
  const itemCount = rubric?.criteria.reduce((n, c) => n + c.items.length, 0) ?? 0;
  const scored = Object.keys(scores).length;
  const total = useMemo(() => Object.values(scores).reduce((a, b) => a + b, 0), [scores]);

  function body() {
    return {
      topic, taught_on: taughtOn || null, comment, criterion_comments: comments,
      scores: Object.entries(scores).map(([item_id, value]) => ({ item_id, score: value })),
    };
  }

  function edited() {
    edits.current += 1;
    setDirty(true);
  }

  async function run(action: () => Promise<Evaluation>, message: string) {
    setPending(true);
    setError("");
    setNotice("");
    const before = edits.current;
    try {
      const result = await action();
      if (edits.current === before) {
        apply(result);
        setNotice(message);
      } else {
        // edited while saving: keep what is on screen (still unsaved), take only the saved status
        setEvaluation(result);
        setNotice("บันทึกร่างแล้ว · มีการแก้ไขหลังจากนั้นที่ยังไม่ได้บันทึก");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  const save = () => run(() => api<Evaluation>(`/evaluations/${kind}/${enrollment}`, { method: "PUT", json: body() }), "บันทึกร่างแล้ว");
  const submit = async () => {
    if (!(await askConfirm({
      title: "ส่งผลการประเมิน?", tone: "primary", icon: Send, confirmLabel: "ส่งผล",
      note: "นักศึกษาจะเห็นคะแนนและความคิดเห็นทันที ดึงกลับมาแก้ได้ภายหลัง",
    }))) return;
    setSending(true);
    run(async () => {
      await api<Evaluation>(`/evaluations/${kind}/${enrollment}`, { method: "PUT", json: body() });
      return api<Evaluation>(`/evaluations/${kind}/${enrollment}/submit`, { method: "POST" });
    }, "ส่งผลแล้ว นักศึกษาเห็นคะแนนและความคิดเห็นแล้ว").finally(() => setSending(false));
  };
  const reopen = () => run(() => api<Evaluation>(`/evaluations/${kind}/${enrollment}/reopen`, { method: "POST" }), "ดึงกลับเป็นร่างแล้ว นักศึกษาจะไม่เห็นจนกว่าจะส่งอีกครั้ง");

  function setScore(itemId: string, value: number | null) {
    edited();
    setScores((current) => {
      const next = { ...current };
      if (value === null) delete next[itemId];
      else next[itemId] = value;
      return next;
    });
  }

  // a radio group: Tab moves between items, the arrow keys change the score within one
  function scoreKeys(e: React.KeyboardEvent<HTMLDivElement>, itemId: string, max: number) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || locked) return;
    e.preventDefault();
    const options = steps(max);
    const at = itemId in scores ? options.indexOf(scores[itemId]) : step > 0 ? -1 : options.length;
    const next = (at + step + options.length) % options.length;
    setScore(itemId, options[next]);
    (e.currentTarget.children[next] as HTMLButtonElement).focus();
  }

  if (error && !evaluation) return <div className="course-workspace"><div className="login-error" role="alert">{error}</div><Link href={`/instructor/exams/${kind}`}>← กลับ</Link></div>;
  if (!rubric || !evaluation) return <p className="muted">กำลังโหลด…</p>;

  return (
    <div className="course-workspace eval-page">
      <section className="course-sheet-heading">
        <div>
          <p className="card-label">{EXAM_LABEL[kind]} · {rubric.name}</p>
          <h2>{evaluation.student.full_name}</h2>
          <p>
            {evaluation.student_number} · {evaluation.cohort} กลุ่ม {evaluation.group_number}
            {kind === "final" && <> · คู่ที่ {evaluation.final_team ?? "–"}{evaluation.teammates.length > 0 && ` (สอนกับ ${evaluation.teammates.map((p) => p.full_name).join(", ")})`}</>}
          </p>
        </div>
        <div className="eval-status">
          <span className={locked ? "feedback-status has-feedback" : "feedback-status"}>{evaluation.status ? EVAL_STATUS_LABEL[evaluation.status] : "ยังไม่เริ่ม"}</span>
          {evaluation.submitted_at && <small className="muted">ส่งเมื่อ {thaiDate(evaluation.submitted_at)}</small>}
        </div>
      </section>

      <section className="eval-context">
        <label>เรื่องที่สอน<input value={topic} maxLength={300} disabled={locked} onChange={(e) => { setTopic(e.target.value); edited(); }} placeholder="เช่น ตัวแปรและชนิดข้อมูลใน Python" /></label>
        <label>วันที่สอน<input type="date" value={taughtOn} disabled={locked} onChange={(e) => { setTaughtOn(e.target.value); edited(); }} /></label>
        <p className="muted">ผู้ประเมิน: {evaluation.evaluator.full_name}</p>
      </section>

      <section className="phase-rubric eval-rubric">
        {rubric.criteria.map((c, n) => {
          const got = c.items.filter((i) => i.id in scores).reduce((n, i) => n + scores[i.id], 0);
          const done = c.items.every((i) => i.id in scores);
          const heading = n === 0 || c.section !== rubric.criteria[n - 1].section ? c.section : null;
          return (
            <div key={c.number}>
              {heading && <h3 className="eval-section">{heading}</h3>}
              <fieldset>
                <legend><span>{c.number}</span>{c.title}<em className={done ? "crit-total is-done" : "crit-total"}>{score(got)} / {c.max_score}</em></legend>
                {c.items.map((i) => (
                  <div className="eval-item" key={i.id}>
                    <label id={`l-${i.id}`}><b>{i.code}</b> {i.title}</label>
                    <div className="score-pills" role="radiogroup" aria-labelledby={`l-${i.id}`} onKeyDown={(e) => scoreKeys(e, i.id, i.max_score)}>
                      {steps(i.max_score).map((v) => (
                        <button key={v} type="button" role="radio" aria-checked={scores[i.id] === v} disabled={locked}
                          tabIndex={scores[i.id] === v || (!(i.id in scores) && v === 0) ? 0 : -1}
                          className={scores[i.id] === v ? "is-on" : v % 1 ? "is-half" : ""}
                          onClick={() => setScore(i.id, scores[i.id] === v ? null : v)}>{score(v)}</button>
                      ))}
                    </div>
                    <span className="muted">เต็ม {i.max_score}</span>
                  </div>
                ))}
                <textarea className="crit-comment" rows={2} maxLength={2000} disabled={locked} placeholder={`ความคิดเห็นข้อ ${c.number} (ถ้ามี)`}
                  value={comments[String(c.number)] ?? ""} onChange={(e) => { setComments({ ...comments, [String(c.number)]: e.target.value }); edited(); }} />
              </fieldset>
            </div>
          );
        })}
      </section>

      <section className="eval-overall">
        <label>ความคิดเห็นโดยรวม / ข้อเสนอแนะ
          <textarea rows={4} maxLength={4000} disabled={locked} value={comment} onChange={(e) => { setComment(e.target.value); edited(); }} placeholder="จุดเด่น สิ่งที่ควรพัฒนา และคำแนะนำ" />
        </label>
      </section>

      <div className="eval-bar">
        <div><strong>{score(total)}</strong><span>/ 100</span><small>ให้คะแนนแล้ว {scored}/{itemCount} ข้อ{dirty ? " · ยังไม่ได้บันทึก" : ""}</small></div>
        {error && <p className="feedback-dialog-error" role="alert">{error}</p>}
        {notice && !error && <p className="eval-notice" role="status">{notice}</p>}
        <div className="eval-actions">
          {locked
            ? <button type="button" className="secondary" onClick={reopen} disabled={pending}>ดึงกลับเป็นร่างเพื่อแก้ไข</button>
            : <>
              <button type="button" className="secondary" onClick={save} disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกร่าง"}</button>
              <button type="button" onClick={submit} disabled={pending || scored < itemCount} title={scored < itemCount ? "ให้คะแนนให้ครบทุกข้อก่อนส่ง" : ""}>ส่งผลให้นักศึกษา</button>
            </>}
        </div>
      </div>
    </div>
  );
}
