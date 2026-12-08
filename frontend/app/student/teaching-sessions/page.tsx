"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SessionList } from "@/components/session-list";
import { api, isActive, type TeachingSession } from "@/lib/api";

export default function Page() {
  const [sessions, setSessions] = useState<TeachingSession[] | null>(null);
  const [error, setError] = useState("");

  // refresh every 10 s while something is still being analysed
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = false;
    const load = () => api<TeachingSession[]>("/teaching-sessions").then((list) => {
      if (stop) return;
      setSessions(list);
      setError("");
      if (list.some((s) => isActive(s.latest_job))) timer = setTimeout(load, 10000);
    }).catch((e) => !stop && setError(e.message));
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  return (
    <section className="system-card">
      <div className="list-heading">
        <div><p className="card-label">PLAN–PRACTICE ALIGNMENT</p><h2>คลิปฝึกสอนของฉัน</h2></div>
        <Link className="solid-link" href="/student/teaching-sessions/upload">+ ส่งคลิปฝึกสอน</Link>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {sessions === null && !error && <p>กำลังโหลด…</p>}
      {sessions?.length === 0 && (
        <div className="empty-plans">
          <strong>ยังไม่มีคลิปฝึกสอน</strong>
          <p>อัปโหลดคลิปการสอนขึ้น YouTube (ตั้งเป็น “ไม่เป็นสาธารณะ” ได้) แล้วนำลิงก์มาส่งที่นี่</p>
          <Link href="/student/teaching-sessions/upload">ส่งคลิปแรก →</Link>
        </div>
      )}
      {sessions && sessions.length > 0 && <SessionList sessions={sessions} base="/student/teaching-sessions" showStudent={false} />}
    </section>
  );
}
