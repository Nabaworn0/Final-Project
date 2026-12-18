"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { api, thaiDate, type CourseSummary, type PracticeStudent } from "@/lib/api";

export default function Page() {
  return <Suspense><PlansByRoom /></Suspense>;
}

/** How each student of a room is getting on with practice: their plans, and how often they checked a clip with the AI. */
function PlansByRoom() {
  const params = useSearchParams();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [rows, setRows] = useState<{ courseId: string; list: PracticeStudent[] } | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const courseId = params.get("course") ?? courses?.[0]?.id;
  const room = params.get("room");
  const roomHref = (r: string | null) => `/instructor/lesson-plans?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  useEffect(() => { api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (courseId) api<PracticeStudent[]>(`/courses/${courseId}/practice-activity`)
      .then((list) => setRows({ courseId, list })).catch((e) => setError(e.message));
  }, [courseId]);

  const loaded = rows && rows.courseId === courseId ? rows.list : null;
  const inRoom = (loaded ?? []).filter((s) => sameRoom(s.cohort, room));
  const q = query.trim().toLowerCase();
  const shown = inRoom.filter((s) =>
    !q || [s.full_name, s.student_number ?? "", ...s.plans.map((p) => p.title)].some((x) => x.toLowerCase().includes(q)));
  const withPlan = inRoom.filter((s) => s.plans.length).length;
  const practised = inRoom.filter((s) => s.sessions).length;

  return (
    <div className="course-workspace dashboard-page">
      <section className="course-sheet-heading">
        <div>
          <h2>แผนการสอนนักศึกษา</h2>
          <p>ความเคลื่อนไหวในการฝึกซ้อมของนักศึกษาแต่ละห้อง: แผนการสอนที่อัปโหลด และจำนวนครั้งที่ซ้อมสอนกับ AI (คลิปและผลวิเคราะห์เป็นของนักศึกษาเอง จึงแสดงเพียงจำนวนครั้งและวันที่)</p>
        </div>
        {courses && courses.length > 1 && (
          <div className="course-sheet-actions">
            <select value={courseId} onChange={(e) => router.push(`/instructor/lesson-plans?course=${e.target.value}`)} aria-label="รายวิชา">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name} · {c.semester}/{c.academic_year}</option>)}
            </select>
          </div>
        )}
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick="ดูความเคลื่อนไหว" />
      {error && <div className="login-error" role="alert">{error}</div>}
      {courses?.length === 0 && <p className="muted">ยังไม่มีรายวิชา</p>}
      {room && !loaded && courseId && !error && <p className="muted">กำลังโหลด…</p>}

      {room && loaded && (
        <>
          <section className="stat-tiles">
            <div><span>นักศึกษา</span><strong>{inRoom.length}</strong><small>ในห้อง {room}</small></div>
            <div><span>อัปโหลดแผนแล้ว</span><strong>{withPlan}/{inRoom.length}</strong><small>คน · แผนรวม {inRoom.reduce((n, s) => n + s.plans.length, 0)} แผน</small></div>
            <div><span>ซ้อมสอนกับ AI แล้ว</span><strong>{practised}/{inRoom.length}</strong><small>คน</small></div>
            <div><span>ซ้อมรวม</span><strong>{inRoom.reduce((n, s) => n + s.sessions, 0)}</strong><small>ครั้ง · วิเคราะห์เสร็จ {inRoom.reduce((n, s) => n + s.analyzed, 0)} ครั้ง</small></div>
          </section>

          <section className="system-card">
            <div className="list-heading-row">
              <div><h3>รายนักศึกษา · {room}</h3></div>
              <input className="plan-search" type="search" placeholder="ค้นหาชื่อ รหัส หรือชื่อแผน" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="ค้นหานักศึกษา" />
            </div>
            <div className="course-table-wrap"><table className="result-table practice-table">
              <thead><tr><th>กลุ่ม</th><th>ชื่อ–นามสกุล</th><th>แผนการสอน</th><th>ซ้อมกับ AI</th><th>ซ้อมล่าสุด</th></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={5} className="muted">{inRoom.length ? "ไม่พบนักศึกษาที่ค้นหา" : "ห้องนี้ยังไม่มีนักศึกษา"}</td></tr>}
                {shown.map((s) => (
                  <tr key={s.enrollment_id}>
                    <td>{s.group_number ?? "–"}</td>
                    <td><strong>{s.full_name}</strong><small className="practice-sub">{s.student_number ?? "—"}</small></td>
                    <td>
                      {s.plans.length === 0 && <span className="feedback-status">ยังไม่มีแผน</span>}
                      {s.plans.map((p) => (
                        <Link key={p.id} className="practice-plan" href={`/instructor/lesson-plans/${p.id}`}>
                          {p.title}<small>v{p.latest_version} · {thaiDate(p.updated_at)}</small>
                        </Link>
                      ))}
                    </td>
                    <td>{s.sessions
                      ? <span className="feedback-status has-feedback">{s.sessions} ครั้ง · วิเคราะห์เสร็จ {s.analyzed}</span>
                      : <span className="feedback-status">ยังไม่ได้ซ้อม</span>}</td>
                    <td>{s.last_practice_at ? thaiDate(s.last_practice_at) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </div>
  );
}
