"use client";

import { useCallback, useEffect, useState } from "react";
import { api, thaiDate, type AiSettings, type AiStatus } from "@/lib/api";

const JOB_LABEL: Record<string, string> = {
  queued: "รอคิว", downloading: "กำลังดึงเสียง", transcribing: "กำลังถอดเสียง", analyzing: "กำลังวิเคราะห์",
  done: "เสร็จแล้ว", failed: "ไม่สำเร็จ",
};
const ASR_LABEL: Record<string, string> = { "openthai-edge": "OpenThai2.1 ASR Edge" };
const same = (a: string, b: string) => a === b || a === `${b}:latest` || b === `${a}:latest`;

export default function AiSettingsPage() {
  const [state, setState] = useState<AiStatus | null>(null);
  const [form, setForm] = useState<AiSettings | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(() => api<AiStatus>("/admin/ai").then((s) => { setState(s); setForm(s.settings); })
    .catch((e) => setMessage({ text: e.message, error: true })), []);
  useEffect(() => { load(); }, [load]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setPending(true);
    setMessage(null);
    try {
      const saved = await api<AiSettings>("/admin/ai/settings", { method: "PUT", json: form });
      setForm(saved);
      setState((s) => (s ? { ...s, settings: saved } : s));
      setMessage({ text: "บันทึกแล้ว มีผลกับงานวิเคราะห์ถัดไป (งานที่กำลังทำอยู่ใช้ค่าเดิม)" });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setPending(false);
    }
  }

  const running = state ? ["queued", "downloading", "transcribing", "analyzing"].reduce((n, k) => n + (state.jobs[k] ?? 0), 0) : 0;
  const installed = state?.models.some((m) => same(m.name, form?.llm_model ?? "")) ?? false;

  return (
    <div className="course-workspace dashboard-page">
      <section className="course-sheet-heading">
        <div>
          <p className="card-label">AI SETTINGS</p>
          <h2>ตั้งค่า AI</h2>
          <p>สถานะระบบถอดเสียงและ LLM ที่ใช้วิเคราะห์คลิปซ้อมสอน หน้านี้แสดงเฉพาะสถานะ ไม่เปิดดูคลิปหรือผลของนักศึกษา</p>
        </div>
        <div className="course-sheet-actions"><button type="button" className="secondary" onClick={() => { setMessage(null); load(); }}>รีเฟรชสถานะ</button></div>
      </section>
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`} role="status">{message.text}</p>}
      {!state && !message && <p className="muted">กำลังโหลด…</p>}

      {state && form && (
        <>
          <section className="stat-tiles">
            <div><span>LLM (Ollama)</span><strong className={state.ollama_ok ? "status-ok" : "status-bad"}>{state.ollama_ok ? "✓ พร้อม" : "✕ ติดต่อไม่ได้"}</strong><small>{state.ollama_ok ? `ติดตั้งแล้ว ${state.models.length} โมเดล` : "ตรวจว่า service ollama ทำงานอยู่"}</small></div>
            <div><span>Worker งานเบื้องหลัง</span><strong className={state.worker_ok ? "status-ok" : "status-bad"}>{state.worker_ok ? "✓ พร้อม" : "✕ ไม่ตอบ"}</strong><small>{state.worker_ok ? "Celery รับงานได้" : "ตรวจว่า service worker ทำงานอยู่"}</small></div>
            <div><span>ถอดเสียง (ASR)</span><strong className="status-ok">{ASR_LABEL[state.asr_engine] ?? state.asr_engine}</strong><small>ทำงานบน CPU ใน worker</small></div>
            <div><span>คิวงานวิเคราะห์</span><strong>{running}</strong><small>งานที่รอหรือกำลังทำ</small></div>
          </section>
          {!state.ollama_ok && state.ollama_error && <p className="form-message is-error">Ollama: {state.ollama_error}</p>}

          <section className="system-card">
            <p className="card-label">SETTINGS</p>
            <h3>ค่าที่ใช้วิเคราะห์</h3>
            <form className="ai-form" onSubmit={save}>
              <label>โมเดล LLM
                <select value={state.models.find((m) => same(m.name, form.llm_model))?.name ?? form.llm_model}
                  onChange={(e) => setForm({ ...form, llm_model: e.target.value })} disabled={!state.ollama_ok}>
                  {!installed && <option value={form.llm_model}>{form.llm_model} (ยังไม่ได้ติดตั้ง)</option>}
                  {state.models.map((m) => <option key={m.name} value={m.name}>{m.name} · {m.size_gb} GB{same(m.name, state.defaults.llm_model) ? " (ค่าเริ่มต้น)" : ""}</option>)}
                </select>
                <small className="muted">ใช้ติดป้ายขั้น M-I-A-P และทบทวนเทียบกับแผน · ค่าเริ่มต้น {state.defaults.llm_model} · ติดตั้งโมเดลเพิ่มด้วยคำสั่ง <code>docker compose exec ollama ollama pull &lt;ชื่อโมเดล&gt;</code></small>
              </label>
              <label>ความยาวคลิปสูงสุด (นาที)
                <input type="number" min={10} max={180} step={5} value={form.max_video_minutes}
                  onChange={(e) => setForm({ ...form, max_video_minutes: Number(e.target.value) })} />
                <small className="muted">คลิปที่ยาวกว่านี้จะไม่ถูกวิเคราะห์ · ค่าเริ่มต้น {state.defaults.max_video_minutes} นาที · ช่วงที่ตั้งได้ 10–180</small>
              </label>
              <div className="eval-actions">
                <button type="button" className="secondary" disabled={pending} onClick={() => setForm(state.defaults)}>คืนค่าเริ่มต้น</button>
                <button type="submit" disabled={pending || !state.ollama_ok}>{pending ? "กำลังบันทึก…" : "บันทึก"}</button>
              </div>
            </form>
          </section>

          <section className="system-card">
            <p className="card-label">QUEUE</p>
            <h3>งานวิเคราะห์ทั้งหมด</h3>
            <div className="job-counts">
              {Object.entries(JOB_LABEL).map(([k, label]) => <span key={k} className={k === "failed" && state.jobs[k] ? "is-bad" : ""}>{label}<b>{state.jobs[k] ?? 0}</b></span>)}
            </div>
            <h4 className="ai-subhead">ข้อผิดพลาดล่าสุด</h4>
            {state.recent_failures.length === 0 && <p className="muted">ไม่มี</p>}
            <ul className="failure-list">
              {state.recent_failures.map((f, i) => <li key={i}><small className="muted">{f.finished_at ? thaiDate(f.finished_at) : "–"}</small><span>{f.error ?? "ไม่ทราบสาเหตุ"}</span></li>)}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
