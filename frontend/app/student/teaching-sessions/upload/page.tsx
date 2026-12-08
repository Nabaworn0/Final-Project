"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, KIND_LABEL, type LessonPlanSummary, type SessionKind, type TeachingSession } from "@/lib/api";

const YOUTUBE = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i;

export default function Page() {
  return <Suspense><SubmitClip /></Suspense>;
}

function SubmitClip() {
  const router = useRouter();
  const presetPlan = useSearchParams().get("plan") ?? "";
  const [plans, setPlans] = useState<LessonPlanSummary[] | null>(null);
  const [kind, setKind] = useState<SessionKind>("weekly");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LessonPlanSummary[]>("/lesson-plans").then(setPlans).catch((e) => setError(e.message));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const url = String(form.get("youtube_url")).trim();
    if (!YOUTUBE.test(url)) return setError("ลิงก์ต้องเป็นคลิป YouTube เช่น https://www.youtube.com/watch?v=…");
    setBusy(true);
    setError("");
    try {
      const ts = await api<TeachingSession>("/teaching-sessions", {
        method: "POST",
        json: {
          title: form.get("title"), youtube_url: url, kind,
          week: kind === "weekly" ? Number(form.get("week")) : null,
          lesson_plan_id: form.get("lesson_plan_id") || null,
        },
      });
      router.push(`/student/teaching-sessions/${ts.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="form-layout">
      <form className="system-card form-card clip-form" onSubmit={submit}>
        <p className="card-label">PRACTICE RECORDING</p>
        <h2>ส่งคลิปฝึกสอน</h2>
        <p className="form-description">วางลิงก์ YouTube ของคลิปการสอน (30–50 นาที ไม่เกิน 70 นาที) ระบบจะถอดเสียงและเทียบกับแผนที่เลือกให้อัตโนมัติ</p>
        {error && <div className="login-error" role="alert">{error}</div>}

        <fieldset className="kind-choice">
          <legend>ประเภทคลิป</legend>
          {(Object.keys(KIND_LABEL) as SessionKind[]).map((k) => (
            <label key={k} className={kind === k ? "is-on" : ""}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} /> {KIND_LABEL[k]}
            </label>
          ))}
        </fieldset>
        {kind === "weekly" && (
          <label>สัปดาห์ที่
            <select name="week" required defaultValue="">
              <option value="" disabled>เลือกสัปดาห์</option>
              {Array.from({ length: 20 }, (_, i) => <option key={i + 1} value={i + 1}>สัปดาห์ที่ {i + 1}</option>)}
            </select>
          </label>
        )}
        <label>ชื่อการฝึกสอน<input name="title" required maxLength={200} placeholder="เช่น ซ้อมสอนเรื่องตัวแปรใน Python" /></label>
        <label>ลิงก์ YouTube<input name="youtube_url" required maxLength={300} inputMode="url" placeholder="https://www.youtube.com/watch?v=…" /></label>
        <label>แผนการสอนที่ใช้เทียบ
          <select name="lesson_plan_id" defaultValue={presetPlan}>
            <option value="">ไม่เลือก (ถอดเสียงอย่างเดียว)</option>
            {plans?.map((p) => <option key={p.id} value={p.id}>{p.title}{p.edited_by_owner ? "" : " (ยังไม่ได้ตรวจขั้น)"}</option>)}
          </select>
        </label>
        {plans?.length === 0 && <p className="session-note">ยังไม่มีแผนการสอน <Link href="/student/lesson-plans/upload">อัปโหลดแผนก่อน →</Link> เพื่อให้ระบบเทียบการสอนกับแผนได้</p>}
        <button className="analyze-button" type="submit" disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งคลิปและเริ่มวิเคราะห์ →"}</button>
      </form>
      <aside className="process-card">
        <p className="card-label">หลังส่งคลิป</p>
        <h3>ระบบทำงานเบื้องหลัง</h3>
        {["ดาวน์โหลดเฉพาะเสียงจาก YouTube", "ถอดเสียงพร้อมเวลาแต่ละช่วง", "จัดแต่ละช่วงเข้าขั้น M-I-A-P", "เทียบกับแผนทีละขั้น", "ลบไฟล์เสียง เก็บแค่ข้อความและผล"].map((item, index) => (
          <div key={item}><span>0{index + 1}</span>{item}</div>
        ))}
        <p className="process-note">ตั้งคลิปเป็น “ไม่เป็นสาธารณะ (Unlisted)” ได้ แต่ห้ามตั้งเป็น “ส่วนตัว (Private)” เพราะระบบจะเปิดไม่ได้</p>
      </aside>
    </div>
  );
}
