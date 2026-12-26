"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Send } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { QuickWords } from "@/components/quick-words";
import { api, EVAL_STATUS_LABEL, score, thaiDate, type CommentPhrase, type Evaluation, type ExamKind, type FrequentPhrases, type Rubric, type Tone } from "@/lib/api";

const steps = (max: number) => Array.from({ length: max * 2 + 1 }, (_, i) => i / 2);

/** What was typed as a score: null when empty, undefined when it is not 0–max in steps of 0.5. */
function parseScore(text: string, max: number): number | null | undefined {
  const plain = text.trim().replace(",", ".").replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
  if (!plain) return null;
  const n = /^\d*\.?\d*$/.test(plain) ? Number(plain) : NaN;
  return n >= 0 && n <= max && Number.isInteger(n * 2) ? n : undefined;
}

export default function Page() {
  const { kind, enrollment } = useParams<{ kind: ExamKind; enrollment: string }>();
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [often, setOften] = useState<FrequentPhrases[]>([]); // found in what they typed before
  const [phrases, setPhrases] = useState<CommentPhrase[]>([]); // the instructor's own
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
    setComment(e.comment ?? "");
    setDirty(false);
  }

  useEffect(() => {
    api<Evaluation>(`/evaluations/${kind}/${enrollment}`)
      .then(async (e) => { setRubric(await api<Rubric>(`/rubrics/${e.rubric_id}`)); apply(e); })
      .catch((e) => setError(e.message));
  }, [kind, enrollment]);

  useEffect(() => {
    api<CommentPhrase[]>("/comment-phrases").then(setPhrases).catch(() => {}); // scoring works without them
    api<FrequentPhrases[]>("/comment-phrases/frequent").then(setOften).catch(() => {});
  }, []);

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
      comment, criterion_comments: comments,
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

  function setNote(key: string, text: string) {
    setComments((current) => ({ ...current, [key]: text }));
    edited();
  }
  async function addPhrase(criterion: string, tone: Tone, text: string) {
    try {
      const made = await api<CommentPhrase>("/comment-phrases", { method: "POST", json: { criterion, tone, text } });
      setPhrases((l) => [...l.filter((p) => p.id !== made.id), made]);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  async function removePhrase(phrase: CommentPhrase) {
    try {
      await api(`/comment-phrases/${phrase.id}`, { method: "DELETE" });
      setPhrases((l) => l.filter((p) => p.id !== phrase.id));
    } catch (e) {
      setError((e as Error).message);
    }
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

  // the same columns for every point, so a score is always in the same place
  const columns = Math.max(...rubric.criteria.flatMap((c) => c.items.map((i) => i.max_score))) * 2 + 1;

  return (
    <div className="course-workspace eval-page">
      <section className="course-sheet-heading">
        <div>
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
        <div><small>วิชา</small><strong>{evaluation.subject ?? "–"}</strong></div>
        <div><small>เรื่องที่สอน</small><strong>{evaluation.topic ?? "นักศึกษายังไม่ได้กรอก"}</strong></div>
        <div><small>ผู้ประเมิน</small><strong>{evaluation.evaluator.full_name}</strong></div>
      </section>

      <nav className="scoring-nav" aria-label="ไปยังหัวข้อ">
        {rubric.criteria.map((c) => {
          const left = c.items.filter((i) => !(i.id in scores)).length;
          return <a key={c.number} href={`#crit-${c.number}`} className={left === 0 ? "is-done" : ""} title={`${c.title}${left ? ` · เหลือ ${left} ข้อ` : " · ครบแล้ว"}`}>{c.number}</a>;
        })}
        <span>กดคะแนนในตาราง หรือพิมพ์ในช่องท้ายแถว (ทีละ 0.5) แล้วกด Enter ไปข้อถัดไป</span>
      </nav>

      <section className="scoring">
        {rubric.criteria.map((c, n) => {
          const got = c.items.filter((i) => i.id in scores).reduce((n, i) => n + scores[i.id], 0);
          const done = c.items.every((i) => i.id in scores);
          const heading = n === 0 || c.section !== rubric.criteria[n - 1].section ? c.section : null;
          const key = String(c.number);
          return (
            <div key={c.number} id={`crit-${c.number}`} className="scoring-part">
              {heading && <h3 className="eval-section">{heading}</h3>}
              <section className="scoring-card" aria-label={`${c.number}. ${c.title}`} style={{ "--cols": columns } as CSSProperties}>
                <header>
                  <span>{c.number}</span><h4>{c.title}</h4>
                  <em className={done ? "is-done" : ""}>{score(got)} / {c.max_score}</em>
                </header>
                {c.items.map((i) => (
                  <div className={i.id in scores ? "scoring-row is-scored" : "scoring-row"} key={i.id}>
                    <span className="scoring-name" id={`l-${i.id}`}><b>{i.code}</b>{i.title}</span>
                    <div className="scoring-scores" role="radiogroup" aria-labelledby={`l-${i.id}`} onKeyDown={(e) => scoreKeys(e, i.id, i.max_score)}>
                      {steps(i.max_score).map((v) => (
                        <button key={v} type="button" role="radio" aria-checked={scores[i.id] === v} disabled={locked}
                          tabIndex={scores[i.id] === v || (!(i.id in scores) && v === 0) ? 0 : -1}
                          onClick={() => setScore(i.id, scores[i.id] === v ? null : v)}>{score(v)}</button>
                      ))}
                    </div>
                    <ScoreInput label={`พิมพ์คะแนนข้อ ${i.code}`} value={scores[i.id]} max={i.max_score} disabled={locked} onScore={(v) => setScore(i.id, v)} />
                  </div>
                ))}
                {(!locked || comments[key]) && (
                  <textarea className="crit-comment" rows={Math.max(2, (comments[key] ?? "").split("\n").length)} maxLength={2000} disabled={locked}
                    placeholder="พิมพ์ Feedback ได้ระหว่างสอบ บรรทัดละ 1 เรื่อง" aria-label={`ความคิดเห็นข้อ ${c.number}`}
                    value={comments[key] ?? ""} onChange={(e) => setNote(key, e.target.value)} />
                )}
                {!locked && (
                  <QuickWords criterion={c} often={often.find((o) => o.criterion === c.title)?.texts ?? []} own={phrases.filter((p) => p.criterion === c.title)} comment={comments[key] ?? ""}
                    onComment={(text) => setNote(key, text)} onAdd={(tone, text) => addPhrase(c.title, tone, text)} onRemove={removePhrase} />
                )}
              </section>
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

/** Typing a score; Enter or the down arrow goes on to the next item, the up arrow back. */
function ScoreInput({ label, value, max, disabled, onScore }: {
  label: string; value: number | undefined; max: number; disabled: boolean; onScore: (v: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // what is being typed stays on screen until the score is changed some other way
  const typed = draft === null ? undefined : parseScore(draft, max);
  const showing = draft !== null && (typed ?? undefined) === value;
  const invalid = showing && typed === undefined && draft.trim() !== "";

  function keys(e: React.KeyboardEvent<HTMLInputElement>) {
    const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const all = [...document.querySelectorAll<HTMLInputElement>(".scoring-input input")];
    all[all.indexOf(e.currentTarget) + step]?.focus();
  }

  return (
    <label className={invalid ? "scoring-input is-wrong" : "scoring-input"}>
      <input type="text" inputMode="decimal" autoComplete="off" maxLength={4} aria-label={label} aria-invalid={invalid} disabled={disabled}
        title={invalid ? `ใส่ได้ 0–${max} ทีละ 0.5` : undefined}
        value={showing ? draft : value === undefined ? "" : String(value)}
        onFocus={(e) => e.target.select()} onKeyDown={keys} onBlur={() => { if (!invalid) setDraft(null); }}
        onChange={(e) => { setDraft(e.target.value); onScore(parseScore(e.target.value, max) ?? null); }} />
      <span>/ {max}</span>
      {invalid && <small role="alert">ใส่ได้ 0–{max} ทีละ 0.5</small>}
    </label>
  );
}
