"use client";

import Link from "next/link";
import { JobStatus } from "@/components/job-status";
import { kindText, thaiDate, type TeachingSession } from "@/lib/api";

/** Clip rows; staff see the student and group as well. */
export function SessionList({ sessions, base, showStudent }: { sessions: TeachingSession[]; base: string; showStudent: boolean }) {
  return (
    <div className="plans-list session-list">
      {sessions.map((s, index) => (
        <article className="plan-row" key={s.id}>
          <span className="plan-order">{String(index + 1).padStart(2, "0")}</span>
          <div>
            <small>
              {showStudent && <>{s.student.full_name}{s.student.student_number ? ` · ${s.student.student_number}` : ""}{s.group_label ? ` · ${s.group_label}` : ""} · </>}
              {kindText(s)} · {thaiDate(s.created_at)}
            </small>
            <h3>{s.title}</h3>
            <p>{s.lesson_plan_title ? `แผน: ${s.lesson_plan_title}` : "ไม่ได้เลือกแผนการสอน (ถอดเสียงอย่างเดียว)"}</p>
          </div>
          <JobStatus job={s.latest_job} />
          <Link className="plan-use-link" href={`${base}/${s.id}`}>เปิดดู →</Link>
        </article>
      ))}
    </div>
  );
}
