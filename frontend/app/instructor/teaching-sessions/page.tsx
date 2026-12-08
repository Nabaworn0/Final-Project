"use client";

import { useEffect, useState } from "react";
import { SessionList } from "@/components/session-list";
import { api, KIND_LABEL, type SessionKind, type TeachingSession } from "@/lib/api";

export default function Page() {
  const [sessions, setSessions] = useState<TeachingSession[] | null>(null);
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState<SessionKind | "">("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams();
    if (mine) params.set("mine", "true");
    if (kind) params.set("kind", kind);
    let stop = false;
    api<TeachingSession[]>(`/teaching-sessions?${params}`)
      .then((list) => { if (!stop) { setSessions(list); setError(""); } })
      .catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [mine, kind]);

  const q = query.trim().toLowerCase();
  const shown = (sessions ?? []).filter((s) =>
    !q || [s.title, s.student.full_name, s.student.student_number ?? "", s.group_label ?? ""].some((x) => x.toLowerCase().includes(q)));

  return (
    <section className="system-card">
      <div className="list-heading">
        <div><p className="card-label">STUDENT TEACHING CLIPS</p><h2>คลิปฝึกสอนของนักศึกษา</h2></div>
      </div>
      <div className="session-filters">
        <input className="plan-search" type="search" placeholder="ค้นหาชื่อคลิป ชื่อ รหัส หรือกลุ่ม" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as SessionKind | "")} aria-label="ประเภทคลิป">
          <option value="">ทุกประเภท</option>
          {(Object.keys(KIND_LABEL) as SessionKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <label className="follow-toggle"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> เฉพาะกลุ่มที่ฉันรับผิดชอบ</label>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {sessions === null && !error && <p>กำลังโหลด…</p>}
      {sessions && shown.length === 0 && <div className="empty-plans"><strong>{sessions.length ? "ไม่พบคลิปที่ค้นหา" : "ยังไม่มีคลิปฝึกสอน"}</strong></div>}
      {shown.length > 0 && <SessionList sessions={shown} base="/instructor/teaching-sessions" showStudent />}
    </section>
  );
}
