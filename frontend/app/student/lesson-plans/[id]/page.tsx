"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LessonPlanDetail } from "@/components/lesson-plan-detail";
import { api, type LessonPlan } from "@/lib/api";

export default function Page() {
  return <Suspense><StudentPlan /></Suspense>;
}

function StudentPlan() {
  const { id } = useParams<{ id: string }>();
  const isNew = useSearchParams().get("new") === "1";
  const router = useRouter();
  const [plan, setPlan] = useState<LessonPlan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LessonPlan>(`/lesson-plans/${id}`).then(setPlan).catch((e) => setError(e.message));
  }, [id]);

  async function uploadVersion(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    setBusy(true);
    setError("");
    try {
      await api(`/lesson-plans/${id}/versions`, { method: "POST", body });
      setPlan(await api<LessonPlan>(`/lesson-plans/${id}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`ลบแผน “${plan?.title}” และไฟล์ทุกเวอร์ชัน? ลบแล้วกู้คืนไม่ได้`)) return;
    try {
      await api(`/lesson-plans/${id}`, { method: "DELETE" });
      router.replace("/student/lesson-plans");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="plan-detail">
      <div className="plan-detail-bar">
        <Link className="back-to-upload" href="/student/lesson-plans">← แผนการสอนทั้งหมด</Link>
        {plan && <div>
          <Link className="solid-link" href={`/student/teaching-sessions/upload?plan=${plan.id}`}>ใช้แผนนี้กับคลิป →</Link>
          <label className="solid-link file-button">{busy ? "กำลังอ่านไฟล์…" : "อัปโหลดไฟล์เวอร์ชันใหม่"}
            <input type="file" hidden disabled={busy} accept=".pdf,.docx" onChange={uploadVersion} />
          </label>
          <button type="button" className="danger-link" onClick={remove}>ลบแผน</button>
        </div>}
      </div>
      {isNew && plan && !plan.versions.at(-1)!.structured.edited_by_owner && (
        <p className="form-message" role="status">อัปโหลดแล้ว กรุณาตรวจขั้นการสอนและนาทีด้านล่าง ถ้าไม่ถูกต้องให้กด “ตรวจ / แก้ไขขั้นการสอน”</p>
      )}
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {!plan && !error && <p>กำลังโหลด…</p>}
      {plan && <LessonPlanDetail key={plan.versions.length} plan={plan} editable onChange={setPlan} />}
    </div>
  );
}
