"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type LessonPlan } from "@/lib/api";

const MAX_MB = 20;

export default function Page() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = new FormData(e.currentTarget).get("file") as File | null;
    if (!file || file.size === 0) return setError("กรุณาเลือกไฟล์แผนการสอนก่อน");
    if (file.size > MAX_MB * 1024 * 1024) return setError(`ไฟล์ต้องไม่เกิน ${MAX_MB} MB`);
    const body = new FormData();
    body.append("file", file);
    setBusy(true);
    setError("");
    try {
      const plan = await api<LessonPlan>("/lesson-plans", { method: "POST", body });
      router.push(`/student/lesson-plans/${plan.id}?new=1`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="upload-first-layout">
      <form className="system-card upload-first-card" onSubmit={submit}>
        <p className="card-label">LESSON PLAN REFERENCE</p>
        <h2>อัปโหลดแผนการสอน</h2>
        <p>ระบบจะอ่านไฟล์และแยกขั้นการสอน M-I-A-P พร้อมเวลาของแต่ละขั้นให้อัตโนมัติ จากนั้นให้ตรวจและแก้ไขให้ถูกต้องก่อนนำไปเทียบกับคลิปฝึกสอน</p>
        {error && <div className="login-error" role="alert">{error}</div>}
        <label className="document-drop-zone">
          <span aria-hidden="true">↑</span>
          <strong>เลือกไฟล์แผนการสอน</strong>
          <small>PDF หรือ DOCX · ไม่เกิน {MAX_MB} MB</small>
          <input name="file" type="file" required accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
        </label>
        <button className="analyze-button" type="submit" disabled={busy}>{busy ? "กำลังอ่านไฟล์…" : "อัปโหลดและแยกขั้นการสอน →"}</button>
        <p className="upload-privacy">แผนการสอนไม่มีการให้คะแนน ใช้เป็นเอกสารอ้างอิงเมื่อวิเคราะห์คลิปฝึกสอนเท่านั้น</p>
      </form>
      <aside className="process-card miap-process upload-guide">
        <p className="card-label">ขั้นตอนการใช้งาน</p>
        <h3>เก็บแผนก่อน แล้วจึงส่งคลิป</h3>
        {["อัปโหลดไฟล์แผนการสอน", "ตรวจขั้น M-I-A-P และนาทีที่ระบบแยกให้", "แก้ไขส่วนที่ไม่ถูกต้อง", "เลือกแผนนี้เมื่อส่งคลิปฝึกสอน", "ระบบถอดเสียงและเทียบกับแผน"].map((item, index) => (
          <div key={item}><span>0{index + 1}</span>{item}</div>
        ))}
        <p className="process-note">แก้ไขไฟล์แล้วอัปโหลดซ้ำได้ ระบบเก็บไฟล์ทุกเวอร์ชันไว้</p>
      </aside>
    </div>
  );
}
