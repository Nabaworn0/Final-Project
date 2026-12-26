"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { CourseCards, CourseWait, useCourseChoice } from "@/components/course-cards";
import { Modal } from "@/components/modal";
import { Mark, StudentList, groupLabel } from "@/components/student-list";
import { api, thaiDate, type PracticeStudent } from "@/lib/api";

export default function Page() {
  return <Suspense><PlansByRoom /></Suspense>;
}

const FILTERS = [
  { label: "ส่งแผนแล้ว", test: (s: PracticeStudent) => s.plans.length > 0 },
  { label: "ยังไม่ส่งแผน", test: (s: PracticeStudent) => !s.plans.length },
];

/** The students of a room, one per line, with whether they sent a lesson plan. A line opens their plans. */
function PlansByRoom() {
  const params = useSearchParams();
  const [rows, setRows] = useState<{ courseId: string; list: PracticeStudent[] } | null>(null);
  const [open, setOpen] = useState<PracticeStudent | null>(null);
  const [error, setError] = useState("");
  const choice = useCourseChoice();
  const courseId = choice.courseId;
  const room = params.get("room");
  const roomHref = (r: string | null) => `/instructor/lesson-plans?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  useEffect(() => {
    if (courseId) api<PracticeStudent[]>(`/courses/${courseId}/practice-activity`)
      .then((list) => setRows({ courseId, list })).catch((e) => setError(e.message));
  }, [courseId]);

  const loaded = rows && rows.courseId === courseId ? rows.list : null;
  const inRoom = (loaded ?? []).filter((s) => sameRoom(s.cohort, room));

  if (choice.picking) return <div className="course-workspace"><CourseCards hrefFor={(id) => `/instructor/lesson-plans?course=${id}`} /></div>;
  if (!courseId) return <CourseWait error={choice.error} />;

  return (
    <div className="course-workspace dashboard-page">
      <section className="course-sheet-heading">
        
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick="ดูแผนการสอน" />
      {error && <div className="login-error" role="alert">{error}</div>}
      {room && !loaded && courseId && !error && <p className="muted">กำลังโหลด…</p>}

      {room && loaded && (
        <StudentList students={inRoom} room={room} filters={FILTERS} onOpen={setOpen}
          searchLabel="ค้นหาชื่อ รหัส หรือชื่อแผน" searchIn={(s) => s.plans.map((p) => p.title)} emptyText="ห้องนี้ยังไม่มีนักศึกษา"
          columns={[
            {
              head: "แผนการสอน",
              cell: (s) => s.plans.length
                ? <><Mark kind="ok">ส่งแผนแล้ว</Mark><small className="plan-list-title">{s.plans[0].title}</small>{s.plans.length > 1 && <small>และอีก {s.plans.length - 1} แผน</small>}</>
                : <Mark kind="none">ยังไม่ส่งแผน</Mark>,
            },
            { head: "แก้ไขล่าสุด", cell: (s) => (s.plans.length ? thaiDate(s.plans[0].updated_at) : "–") },
          ]} />
      )}
      <Modal open={open !== null} onClose={() => setOpen(null)} title={open?.full_name ?? ""}>
        {open && <StudentDetail student={open} />}
      </Modal>
    </div>
  );
}

function StudentDetail({ student: s }: { student: PracticeStudent }) {
  return (
    <div className="plan-student">
      <p className="modal-note">{s.student_number ?? "—"} · {groupLabel(s)}</p>
      <h3>แผนการสอน{s.plans.length > 1 && ` (${s.plans.length})`}</h3>
      {s.plans.length === 0 && <p>ยังไม่ส่งแผน</p>}
      {s.plans.length > 0 && <ul>{s.plans.map((p) => (
        <li key={p.id}>
          <span><strong>{p.title}</strong><small>ฉบับที่ {p.latest_version} · {thaiDate(p.updated_at)}</small></span>
          <Link href={`/instructor/lesson-plans/${p.id}`} aria-label={`ดูแผน ${p.title}`}>ดูแผน</Link>
        </li>
      ))}</ul>}
    </div>
  );
}
