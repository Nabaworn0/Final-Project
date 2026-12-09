"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, thaiDate, type LessonPlanSummary } from "@/lib/api";

export default function Page() {
  const [plans, setPlans] = useState<LessonPlanSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<LessonPlanSummary[]>("/lesson-plans").then(setPlans).catch((e) => setError(e.message));
  }, []);

  return (
    <section className="system-card">
      <div className="list-heading">
        <div><p className="card-label">LESSON PLAN REFERENCES</p><h2>แผนการสอนที่อัปโหลดไว้</h2></div>
        <Link className="solid-link" href="/student/lesson-plans/upload">+ อัปโหลดแผนใหม่</Link>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {plans === null && !error && <p>กำลังโหลด…</p>}
      {plans?.length === 0 && (
        <div className="empty-plans">
          <strong>ยังไม่มีแผนการสอน</strong>
          <p>อัปโหลดแผนก่อน เพื่อใช้เป็นเอกสารอ้างอิงเมื่อส่งคลิปฝึกสอน</p>
          <Link href="/student/lesson-plans/upload">อัปโหลดแผนแรก →</Link>
        </div>
      )}
      {plans && plans.length > 0 && (
        <div className="plans-list">
          {plans.map((plan, index) => (
            <article className="plan-row" key={plan.id}>
              <span className="plan-order">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <small>เวอร์ชัน {plan.latest_version} · แก้ไขล่าสุด {thaiDate(plan.updated_at)}</small>
                <h3>{plan.title}</h3>
                <p>{plan.stage_count} ขั้น · {plan.duration_minutes} นาที</p>
              </div>
              <span className={plan.edited_by_owner ? "status-good" : "status waiting"}>{plan.edited_by_owner ? "ตรวจขั้นแล้ว" : "ควรตรวจขั้นการสอน"}</span>
              <Link className="plan-use-link" href={`/student/lesson-plans/${plan.id}`}>เปิดดู →</Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
