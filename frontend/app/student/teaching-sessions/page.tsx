"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PracticeMovement } from "@/components/practice-movement";
import { SessionList } from "@/components/session-list";
import { api, isActive, type PracticeResult, type TeachingSession } from "@/lib/api";

export default function Page() {
  const [sessions, setSessions] = useState<TeachingSession[] | null>(null);
  const [results, setResults] = useState<PracticeResult[]>([]);
  const [error, setError] = useState("");

  // refresh every 10 s while something is still being analysed
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = false;
    const load = () => api<TeachingSession[]>("/teaching-sessions").then((list) => {
      if (stop) return;
      setSessions(list);
      setError("");
      api<PracticeResult[]>("/me/practice-results").then((r) => !stop && setResults(r)).catch(() => {});
      if (list.some((s) => isActive(s.latest_job))) timer = setTimeout(load, 10000);
    }).catch((e) => !stop && setError(e.message));
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  return (
    <>
      <section className="system-card">
      <div className="list-heading">
        <div />
        <Link className="solid-link" href="/student/teaching-sessions/upload">+ เพิ่มการซ้อมสอน</Link>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {sessions === null && !error && <p>กำลังโหลด…</p>}
      {sessions?.length === 0 && (
        <div className="empty-plans">
          <strong>ยังไม่มีการซ้อมสอน</strong>
          <p>อัดเสียงหรือวิดีโอตอนซ้อมสอน แล้วส่งเป็นไฟล์เสียงหรือลิงก์ YouTube ให้ระบบช่วยดู</p>
          <Link href="/student/teaching-sessions/upload">เริ่มซ้อมครั้งแรก →</Link>
        </div>
      )}
      {sessions && sessions.length > 0 && <SessionList sessions={sessions} />}
    </section>
    {results.length > 0 && (
      <section className="system-card my-movement">
        <h3>พัฒนาการของคุณ</h3>
        <p>อาจารย์ประจำกลุ่มเห็นตารางนี้ แต่ไม่เห็นคลิปและข้อความถอดเสียง</p>
        <PracticeMovement results={results} />
      </section>
    )}
    </>
  );
}
