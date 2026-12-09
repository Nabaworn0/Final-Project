"use client";

import { useCallback, useEffect, useState } from "react";
import { useUser } from "@/components/session";
import { api, thaiDate, type WeeklyStudent } from "@/lib/api";

export default function Page() {
  const user = useUser();
  const [students, setStudents] = useState<WeeklyStudent[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<WeeklyStudent | null>(null);

  const load = useCallback(() => api<WeeklyStudent[]>("/weekly-feedback/students").then(setStudents).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const canWrite = user.role === "instructor";
  const groups = new Map<string, WeeklyStudent[]>();
  for (const s of students ?? []) {
    const key = `${s.course} · ${s.cohort} · กลุ่ม ${s.group_number}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div>
          <p className="card-label">WEEKLY PRACTICE</p>
          <h2>ซ้อมสอนรายสัปดาห์</h2>
          <p>{canWrite ? "นักศึกษาในกลุ่มที่คุณเป็นอาจารย์ประจำ · กดชื่อเพื่อเขียน Feedback รายสัปดาห์ (ไม่มีคะแนน)" : "Feedback รายสัปดาห์ของทุกกลุ่ม (ผู้ดูแลระบบดูได้อย่างเดียว)"}</p>
        </div>
      </section>
      {error && <div className="login-error" role="alert">{error}</div>}
      {students === null && !error && <p className="muted">กำลังโหลด…</p>}
      {students?.length === 0 && (
        <section className="weekly-student-table"><p className="sheet-empty-cell" style={{ padding: 24 }}>
          ยังไม่มีนักศึกษา: ต้องเป็นอาจารย์ประจำกลุ่มก่อน (ตั้งได้ที่หน้า &quot;ห้องเรียน&quot;)
        </p></section>
      )}
      {[...groups].map(([title, rows]) => (
        <section className="weekly-student-table" key={title} style={{ marginBottom: 22 }}>
          <div className="weekly-table-heading"><div><p className="card-label">STUDENT LIST</p><h3>{title}</h3></div><span>{rows.length} คน</span></div>
          <div className="course-table-wrap"><table>
            <thead><tr><th>ลำดับที่</th><th>รหัสนักศึกษา</th><th>ชื่อ–นามสกุล</th><th>Feedback ล่าสุด</th><th>จำนวนสัปดาห์</th></tr></thead>
            <tbody>{rows.map((s) => {
              const latest = s.feedback[0];
              return (
                <tr key={s.enrollment_id}>
                  <td>{s.seq}</td>
                  <td>{s.student_number ?? "—"}</td>
                  <td><button type="button" className="weekly-student-name" onClick={() => setOpen(s)}>{s.full_name}</button></td>
                  <td>{latest ? <span className="feedback-status has-feedback">สัปดาห์ที่ {latest.week} · {latest.comment.slice(0, 40)}{latest.comment.length > 40 ? "…" : ""}</span> : <span className="feedback-status">ยังไม่มี</span>}</td>
                  <td>{s.feedback.length}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </section>
      ))}
      {open && <FeedbackDialog student={open} canWrite={canWrite} onClose={() => setOpen(null)} onSaved={async () => {
        const fresh = await api<WeeklyStudent[]>("/weekly-feedback/students");
        setStudents(fresh);
        setOpen(fresh.find((s) => s.enrollment_id === open.enrollment_id) ?? null);
      }} />}
    </div>
  );
}

function FeedbackDialog({ student, canWrite, onClose, onSaved }: {
  student: WeeklyStudent; canWrite: boolean; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const nextWeek = Math.min(20, (student.feedback[0]?.week ?? 0) + 1);
  const [week, setWeek] = useState(nextWeek);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const existing = student.feedback.find((f) => f.week === week);

  function pick(w: number) {
    setWeek(w);
    setComment(student.feedback.find((f) => f.week === w)?.comment ?? "");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await api(`/weekly-feedback/${student.enrollment_id}/${week}`, { method: "PUT", json: { comment } });
      await onSaved();
      setComment("");
      setWeek(Math.min(20, week + 1));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function remove(w: number) {
    if (!confirm(`ลบ Feedback สัปดาห์ที่ ${w}?`)) return;
    setPending(true);
    try {
      await api(`/weekly-feedback/${student.enrollment_id}/${w}`, { method: "DELETE" });
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="feedback-dialog-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !pending) onClose(); }}>
      <section className="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
        <header>
          <div><p className="card-label">WEEKLY FEEDBACK</p><h3 id="feedback-title">{student.full_name}</h3><span>{student.student_number} · {student.cohort} กลุ่ม {student.group_number}</span></div>
          <button type="button" aria-label="ปิด" onClick={onClose} disabled={pending}>×</button>
        </header>
        {canWrite && (
          <form onSubmit={save}>
            {error && <p className="feedback-dialog-error" role="alert">{error}</p>}
            <label>สัปดาห์ที่<input type="number" min={1} max={20} value={week} onChange={(e) => pick(Number(e.target.value))} required /></label>
            <label>Feedback หรือคอมเมนต์{existing && <small className="muted"> (มีของสัปดาห์นี้แล้ว บันทึกจะเป็นการแก้ไข)</small>}
              <textarea rows={6} maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="สิ่งที่ทำได้ดี สิ่งที่ควรปรับ และเป้าหมายครั้งถัดไป" required />
            </label>
            <div className="feedback-dialog-actions">
              <button type="button" onClick={onClose} disabled={pending}>ปิด</button>
              <button type="submit" disabled={pending || !comment.trim()}>{pending ? "กำลังบันทึก…" : existing ? "บันทึกการแก้ไข" : "บันทึก Feedback"}</button>
            </div>
          </form>
        )}
        <div className="weekly-history">
          <h4>Feedback ที่ผ่านมา</h4>
          {student.feedback.length === 0 && <p className="muted">ยังไม่มี</p>}
          {student.feedback.map((f) => (
            <article key={f.id}>
              <header><strong>สัปดาห์ที่ {f.week}</strong><span>{f.instructor.full_name} · {thaiDate(f.updated_at)}</span></header>
              <p>{f.comment}</p>
              {canWrite && <div className="weekly-history-actions">
                <button type="button" onClick={() => pick(f.week)} disabled={pending}>แก้ไข</button>
                <button type="button" onClick={() => remove(f.week)} disabled={pending}>ลบ</button>
              </div>}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
