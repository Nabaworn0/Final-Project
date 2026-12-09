"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, thaiDate, type LessonPlanSummary } from "@/lib/api";

export default function Page() {
  const [plans, setPlans] = useState<LessonPlanSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<LessonPlanSummary[]>("/lesson-plans").then(setPlans).catch((e) => setError(e.message));
  }, []);

  const q = query.trim().toLowerCase();
  const shown = (plans ?? []).filter((p) =>
    !q || [p.title, p.owner.full_name, p.owner.student_number ?? ""].some((x) => x.toLowerCase().includes(q)));

  return (
    <section className="system-card">
      <div className="list-heading">
        <div><p className="card-label">STUDENT LESSON PLANS</p><h2>แผนการสอนของนักศึกษา</h2></div>
        <input className="plan-search" type="search" placeholder="ค้นหาชื่อแผน ชื่อ หรือรหัสนักศึกษา" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {plans === null && !error && <p>กำลังโหลด…</p>}
      {plans && shown.length === 0 && <div className="empty-plans"><strong>{plans.length ? "ไม่พบแผนที่ค้นหา" : "ยังไม่มีนักศึกษาอัปโหลดแผนการสอน"}</strong></div>}
      {shown.length > 0 && (
        <div className="plans-list">
          {shown.map((plan, index) => (
            <article className="plan-row" key={plan.id}>
              <span className="plan-order">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <small>{plan.owner.full_name}{plan.owner.student_number ? ` · ${plan.owner.student_number}` : ""}</small>
                <h3>{plan.title}</h3>
                <p>v{plan.latest_version} · {plan.stage_count} ขั้น · {plan.duration_minutes} นาที · {thaiDate(plan.updated_at)}</p>
              </div>
              <span className={plan.edited_by_owner ? "status-good" : "status waiting"}>{plan.edited_by_owner ? "นักศึกษาตรวจขั้นแล้ว" : "ยังไม่ได้ตรวจขั้น"}</span>
              <Link className="plan-use-link" href={`/instructor/lesson-plans/${plan.id}`}>เปิดดู →</Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
