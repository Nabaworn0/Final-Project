"use client";

import Link from "next/link";
import { JobStatus } from "@/components/job-status";
import { SOURCE_LABEL, thaiDate, type TeachingSession } from "@/lib/api";

/** The student's practice recordings. */
export function SessionList({ sessions }: { sessions: TeachingSession[] }) {
  return (
    <div className="plans-list session-list">
      {sessions.map((s, index) => (
        <article className="plan-row" key={s.id}>
          <span className="plan-order">{String(index + 1).padStart(2, "0")}</span>
          <div>
            <small>{SOURCE_LABEL[s.source]} · {thaiDate(s.created_at)}</small>
            <h3>{s.title}</h3>
            <p>{s.lesson_plan_title ? `เทียบกับแผน: ${s.lesson_plan_title}` : "ไม่ได้เลือกแผนการสอน (ถอดเสียงอย่างเดียว)"}</p>
          </div>
          <JobStatus job={s.latest_job} />
          <Link className="plan-use-link" href={`/student/teaching-sessions/${s.id}`}>เปิดดู →</Link>
        </article>
      ))}
    </div>
  );
}
