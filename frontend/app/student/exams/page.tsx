"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CircleCheck } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, courseLabel, EXAM_LABEL, ROOM_STATUS_LABEL, thaiDate, type ExamKind, type MyExam, type MyExamEntry } from "@/lib/api";

const KINDS: ExamKind[] = ["midterm", "final"];

/** Each exam of the student: where and when, what they will teach, and their partner for the final. */
export default function Page() {
  const [exams, setExams] = useState<MyExam[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { api<MyExam[]>("/me/exams").then(setExams).catch((e) => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <div className="login-error" role="alert">{error}</div>;
  if (!exams) return <p className="muted">กำลังโหลด…</p>;
  return (
    <div className="course-workspace">
      {exams.length === 0 && <section className="system-card"><p className="muted">ยังไม่ได้อยู่ในรายวิชาใด</p></section>}
      {exams.map((m) => (
        <section key={m.enrollment_id} className="my-exam">
          <h2>{courseLabel(m)}</h2>
          <div className="my-exam-grid">
            {KINDS.map((kind) => {
              const r = m.rooms.find((x) => x.kind === kind);
              const entry = m.entries.find((x) => x.kind === kind);
              return (
                <article key={kind} className="system-card">
                  <header>
                    <h3>{EXAM_LABEL[kind]}</h3>
                    {r && <b className={`exam-badge is-${r.status}`}>{ROOM_STATUS_LABEL[r.status]}</b>}
                  </header>
                  <p className="muted">
                    {r ? <>กลุ่มสอบ {r.number}{r.order !== null && <> · <strong>สอบลำดับที่ {r.order}</strong></>} · {r.place ? `ห้อง ${r.place}` : "ยังไม่ระบุห้อง"} · {r.starts_at ? `นัดสอบ ${thaiDate(r.starts_at)}` : "ยังไม่ระบุเวลา"}</>
                      : "อาจารย์ยังไม่ได้จัดกลุ่มสอบ"}
                  </p>
                  {entry && <EntryForm enrollmentId={m.enrollment_id} entry={entry} />}
                  {kind === "final" && <Pair exam={m} onChanged={load} />}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** What the student will teach: the form once the instructor opens it, then what was sent, with edit and
 * delete until the day of the exam. */
function EntryForm({ enrollmentId, entry }: { enrollmentId: string; entry: MyExamEntry }) {
  const [saved, setSaved] = useState(entry);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/me/exams/${enrollmentId}/${entry.kind}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setSaved(await api<MyExamEntry>(url, { method: "PUT", json: { subject, topic } }));
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ส่งไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  function edit() {
    setSubject(saved.subject ?? "");
    setTopic(saved.topic ?? "");
    setError("");
    setEditing(true);
  }
  async function remove() {
    const ok = await askConfirm({
      title: "ลบวิชาและเรื่องที่ส่งไว้?", target: `${saved.subject} · ${saved.topic}`, permanent: true, confirmLabel: "ลบ",
      note: "กรอกส่งใหม่ได้จนกว่าจะสอบ",
      run: async () => setSaved(await api<MyExamEntry>(url, { method: "DELETE" })),
    });
    if (ok) { setSubject(""); setTopic(""); }
  }

  if (saved.topic && !editing) return (
    <div className="exam-entry-view">
      <p className="exam-entry-sent"><CircleCheck size={18} aria-hidden /> ส่งให้อาจารย์แล้ว</p>
      <dl>
        <div><dt>วิชา</dt><dd>{saved.subject}</dd></div>
        <div><dt>เรื่องที่จะสอน</dt><dd>{saved.topic}</dd></div>
      </dl>
      {saved.can_edit ? (
        <div className="exam-entry-save">
          <button type="button" className="secondary" onClick={edit}>แก้ไข</button>
          <button type="button" className="secondary is-delete" onClick={remove}>ลบ</button>
          <span className="muted">แก้ไขหรือลบได้ก่อนถึงวันสอบ</span>
        </div>
      ) : <p className="muted">{saved.open ? "ถึงวันสอบแล้ว แก้ไขไม่ได้" : "อาจารย์ปิดการกรอกแล้ว แก้ไขไม่ได้"}</p>}
    </div>
  );
  if (!saved.can_edit) return <p className="exam-entry-wait">{saved.open ? "การสอบจบแล้ว ไม่ได้ส่งวิชาและเรื่องที่สอน" : "อาจารย์ยังไม่เปิดให้กรอกวิชาและเรื่องที่จะสอน"}</p>;
  return (
    <form className="exam-entry" onSubmit={save}>
      <label>วิชา<input value={subject} maxLength={200} required disabled={busy} onChange={(e) => setSubject(e.target.value)} placeholder="เช่น วิทยาการคำนวณ ม.4" /></label>
      <label>เรื่องที่จะสอน<input value={topic} maxLength={300} required disabled={busy} onChange={(e) => setTopic(e.target.value)} placeholder="เช่น ตัวแปรและชนิดข้อมูลใน Python" /></label>
      {error && <p className="login-error" role="alert">{error}</p>}
      <div className="exam-entry-save">
        <button type="submit" disabled={busy || !subject.trim() || !topic.trim()}>{busy ? "กำลังส่ง…" : editing ? "บันทึกการแก้ไข" : "ส่งให้อาจารย์"}</button>
        {editing && <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(false)}>ยกเลิก</button>}
      </div>
    </form>
  );
}

function Pair({ exam: m, onChanged }: { exam: MyExam; onChanged: () => void }) {
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act(run: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await run();
      setChoice("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
    } finally {
      setBusy(false);
      onChanged(); // also after a refusal: the friend may have paired with someone else
    }
  }
  const ask = (partner_id: string) => act(() => api("/me/pair-request", { method: "PUT", json: { enrollment_id: m.enrollment_id, partner_id } }));
  const drop = (from: string) => act(() => api(`/me/pair-request/${from}`, { method: "DELETE" }));

  return (
    <div className="my-exam-pair">
      <strong>คู่สอบปลายภาค</strong>
      {error && <p className="login-error" role="alert">{error}</p>}
      {m.team !== null && <p>{m.partners.length ? <>คู่ที่ {m.team} · สอนกับ {m.partners.map((p) => p.full_name).join(", ")}</> : "ตอนนี้ไม่มีคู่แล้ว แจ้งอาจารย์เพื่อจับคู่ใหม่"} <small className="muted">ถ้าต้องการเปลี่ยนคู่ให้แจ้งอาจารย์</small></p>}
      {m.team === null && m.pair_mode === "instructor" && <p className="muted">ปีนี้อาจารย์เป็นผู้จับคู่ให้ ยังไม่ได้จับคู่ของคุณ</p>}
      {m.team === null && m.pair_mode === "student" && (
        <>
          {m.incoming.map((p) => (
            <div key={p.enrollment_id} className="pair-row">
              <span><b>{p.full_name}</b> ขอเป็นคู่กับคุณ</span>
              <button type="button" disabled={busy} onClick={() => ask(p.enrollment_id)}>ตอบรับ</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => drop(p.enrollment_id)}>ปฏิเสธ</button>
            </div>
          ))}
          {m.asked ? (
            <div className="pair-row">
              <span>ส่งคำขอถึง <b>{m.asked.full_name}</b> แล้ว รอตอบรับ</span>
              <button type="button" className="secondary" disabled={busy} onClick={() => drop(m.enrollment_id)}>ยกเลิกคำขอ</button>
            </div>
          ) : m.candidates.length === 0 ? <p className="muted">เพื่อนในห้องมีคู่ครบแล้ว แจ้งอาจารย์</p> : (
            <div className="pair-row">
              <select value={choice} aria-label="เลือกเพื่อนที่จะสอบคู่กัน" onChange={(e) => setChoice(e.target.value)}>
                <option value="">เลือกเพื่อนในห้อง</option>
                {m.candidates.map((p) => <option key={p.enrollment_id} value={p.enrollment_id}>{p.full_name} · {p.student_number}</option>)}
              </select>
              <button type="button" disabled={busy || !choice} onClick={() => ask(choice)}>ส่งคำขอจับคู่</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
