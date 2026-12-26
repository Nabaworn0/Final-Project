"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, SOURCE_LABEL, type ClipSource, type LessonPlanSummary, type TeachingSession } from "@/lib/api";

const YOUTUBE = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i;
const AUDIO_EXT = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "webm"];
const MAX_MB = 300;

/** multipart upload with progress (fetch cannot report upload progress) */
function uploadAudio(body: FormData, onProgress: (fraction: number) => void): Promise<TeachingSession> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/teaching-sessions/audio");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { detail?: unknown } & Partial<TeachingSession> = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status === 201) resolve(data as TeachingSession);
      else reject(new Error(typeof data.detail === "string" ? data.detail : `อัปโหลดไม่สำเร็จ (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("อัปโหลดไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่"));
    xhr.send(body);
  });
}

export default function Page() {
  return <Suspense><AddPractice /></Suspense>;
}

function AddPractice() {
  const router = useRouter();
  const presetPlan = useSearchParams().get("plan") ?? "";
  const [plans, setPlans] = useState<LessonPlanSummary[] | null>(null);
  const [source, setSource] = useState<ClipSource>("youtube");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    api<LessonPlanSummary[]>("/lesson-plans").then(setPlans).catch((e) => setError(e.message));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const title = String(form.get("title")).trim();
    const plan = String(form.get("lesson_plan_id") || "");
    setError("");
    try {
      let ts: TeachingSession;
      if (source === "youtube") {
        const url = String(form.get("youtube_url")).trim();
        if (!YOUTUBE.test(url)) return setError("ลิงก์ต้องเป็นคลิป YouTube เช่น https://www.youtube.com/watch?v=…");
        setProgress(0);
        ts = await api<TeachingSession>("/teaching-sessions", { method: "POST", json: { title, youtube_url: url, lesson_plan_id: plan || null } });
      } else {
        const file = form.get("file") as File | null;
        const ext = file?.name.split(".").pop()?.toLowerCase() ?? "";
        if (!file || file.size === 0) return setError("กรุณาเลือกไฟล์เสียง");
        if (!AUDIO_EXT.includes(ext)) return setError(`รองรับไฟล์ ${AUDIO_EXT.join(", ").toUpperCase()}`);
        if (file.size > MAX_MB * 1024 * 1024) return setError(`ไฟล์ต้องไม่เกิน ${MAX_MB} MB`);
        const body = new FormData();
        body.append("title", title);
        if (plan) body.append("lesson_plan_id", plan);
        body.append("file", file);
        setProgress(0);
        ts = await uploadAudio(body, setProgress);
      }
      router.push(`/student/teaching-sessions/${ts.id}`);
    } catch (err) {
      setError((err as Error).message);
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="form-layout">
      <form className="system-card form-card clip-form" onSubmit={submit}>
        <h2>ให้ระบบช่วยดูการสอน</h2>
        <p className="form-description">ส่งการซ้อมสอนของคุณเป็นลิงก์ YouTube หรือไฟล์เสียง ระบบจะถอดเสียงและบอกว่าการสอนตรงกับแผนแต่ละขั้นแค่ไหน ใช้ทบทวนตัวเอง ไม่ใช่การส่งงาน คลิปและข้อความถอดเสียงมีแค่คุณที่เห็น ส่วนอาจารย์ประจำกลุ่มเห็นผลสรุปว่าแต่ละขั้นตรงตามแผนและตรงเวลาหรือไม่</p>
        {error && <div className="login-error" role="alert">{error}</div>}

        <fieldset className="kind-choice">
          <legend>ส่งแบบ</legend>
          {(Object.keys(SOURCE_LABEL) as ClipSource[]).map((k) => (
            <label key={k} className={source === k ? "is-on" : ""}>
              <input type="radio" name="source" value={k} checked={source === k} onChange={() => setSource(k)} disabled={busy} /> {SOURCE_LABEL[k]}
            </label>
          ))}
        </fieldset>
        <label>ชื่อการซ้อม<input name="title" required maxLength={200} placeholder="เช่น ซ้อมสอนเรื่องตัวแปรใน Python ครั้งที่ 2" disabled={busy} /></label>
        {source === "youtube" ? (
          <label>ลิงก์ YouTube<input name="youtube_url" required maxLength={300} inputMode="url" placeholder="https://www.youtube.com/watch?v=…" disabled={busy} /></label>
        ) : (
          <label className="document-drop-zone audio-drop">
            <span aria-hidden="true">♪</span>
            <strong>เลือกไฟล์เสียง</strong>
            <small>MP3, M4A, WAV, AAC, OGG, FLAC · ไม่เกิน {MAX_MB} MB · ยาวไม่เกิน 70 นาที</small>
            <input name="file" type="file" required accept={AUDIO_EXT.map((x) => `.${x}`).join(",") + ",audio/*"} disabled={busy} />
          </label>
        )}
        <label>แผนการสอนที่ใช้เทียบ
          <select name="lesson_plan_id" defaultValue={presetPlan} disabled={busy}>
            <option value="">ไม่เลือก (ถอดเสียงอย่างเดียว)</option>
            {plans?.map((p) => <option key={p.id} value={p.id}>{p.title}{p.edited_by_owner ? "" : " (ยังไม่ได้ตรวจขั้น)"}</option>)}
          </select>
        </label>
        {plans?.length === 0 && <p className="session-note">ยังไม่มีแผนการสอน <Link href="/student/lesson-plans/upload">อัปโหลดแผนก่อน →</Link> เพื่อให้ระบบเทียบการสอนกับแผนได้</p>}
        {busy && source === "audio" && (
          <div className="upload-progress" role="status"><i style={{ width: `${Math.round(progress * 100)}%` }} /><span>กำลังอัปโหลด {Math.round(progress * 100)}%</span></div>
        )}
        <button className="analyze-button" type="submit" disabled={busy}>{busy ? "กำลังส่ง…" : "เริ่มวิเคราะห์ →"}</button>
      </form>
      <aside className="process-card">
        <p className="card-label">หลังส่ง</p>
        <h3>ระบบทำงานเบื้องหลัง</h3>
        {["รับเสียงจาก YouTube หรือไฟล์ที่อัปโหลด", "ถอดเสียงพร้อมเวลาแต่ละช่วง", "จัดแต่ละช่วงเข้าขั้น M-I-A-P", "เทียบกับแผนทีละขั้น", "แสดงผลคู่กับเสียง กดฟังตรงช่วงที่สนใจได้"].map((item, index) => (
          <div key={item}><span>0{index + 1}</span>{item}</div>
        ))}
        <p className="process-note">ลิงก์ YouTube ตั้งเป็น “ไม่เป็นสาธารณะ (Unlisted)” ได้ แต่ห้ามตั้งเป็น “ส่วนตัว (Private)” · ไฟล์เสียงเก็บไว้ให้ฟังย้อนหลัง ลบได้ทุกเมื่อ</p>
      </aside>
    </div>
  );
}
