"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LessonPlanDetail } from "@/components/lesson-plan-detail";
import { api, type LessonPlan } from "@/lib/api";

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const [plan, setPlan] = useState<LessonPlan | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<LessonPlan>(`/lesson-plans/${id}`).then(setPlan).catch((e) => setError(e.message));
  }, [id]);

  return (
    <div className="plan-detail">
      <div className="plan-detail-bar"><Link className="back-to-upload" href="/instructor/lesson-plans">← แผนการสอนทั้งหมด</Link></div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {!plan && !error && <p>กำลังโหลด…</p>}
      {plan && <LessonPlanDetail plan={plan} editable={false} />}
    </div>
  );
}
