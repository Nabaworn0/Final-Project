"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useUser } from "@/components/session";
import { api, type CourseDetail, type CourseSummary, type ImportReport } from "@/lib/api";

export default function Page() {
  return <Suspense><CoursesWorkspace /></Suspense>;
}

function CoursesWorkspace() {
  const user = useUser();
  const router = useRouter();
  const params = useSearchParams();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const selectedId = params.get("course") ?? courses?.[0]?.id;

  const loadCourses = useCallback(() => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)), []);
  const loadCourse = useCallback(() => {
    if (selectedId) api<CourseDetail>(`/courses/${selectedId}`).then(setCourse).catch((e) => setError(e.message));
  }, [selectedId]);
  useEffect(() => { loadCourses(); }, [loadCourses]);
  useEffect(() => { loadCourse(); }, [loadCourse]);

  async function onCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setError("");
    try {
      const created = await api<CourseSummary>("/courses", {
        method: "POST",
        json: { code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) },
      });
      setCreating(false);
      await loadCourses();
      router.push(`/instructor/courses?course=${created.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const students = course?.cohorts.flatMap((c) => c.students) ?? [];
  const groupCount = course?.cohorts.reduce((n, c) => n + c.groups.length, 0) ?? 0;
  const ungrouped = students.filter((s) => s.group_number === null).length;

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div>
          <p className="card-label">CLASSROOM WORKSPACE</p>
          <h2>{course ? `${course.code} ${course.name}` : "รายวิชาและห้องเรียน"}</h2>
          <p>{course ? `ภาคเรียนที่ ${course.semester}/${course.academic_year} · นำเข้ารายชื่อจาก Excel แล้วเลือกห้องเรียนเพื่อจัดกลุ่ม` : "เลือกรายวิชาเพื่อดูและจัดการรายชื่อนักศึกษา"}</p>
        </div>
        {user.role === "admin" && (
          <div className="course-sheet-actions">
            <button type="button" className="secondary" onClick={() => setCreating(!creating)}>+ สร้างรายวิชา</button>
          </div>
        )}
      </section>

      {error && <p className="form-message is-error" role="alert">{error}</p>}

      {creating && (
        <section className="course-sheet-editor">
          <div className="course-editor-heading">
            <div><p className="card-label">NEW COURSE</p><h3>สร้างรายวิชา</h3></div>
            <button type="button" className="course-editor-close" aria-label="ปิด" onClick={() => setCreating(false)}>×</button>
          </div>
          <form onSubmit={onCreate}>
            <fieldset className="course-fields">
              <label>รหัสวิชา<input name="code" required /></label>
              <label>ชื่อวิชา<input name="name" required defaultValue="ฝึกปฏิบัติการสอน 1" /></label>
              <label>ปีการศึกษา (พ.ศ.)<input name="academic_year" type="number" required defaultValue={2568} /></label>
              <label>ภาคเรียน<input name="semester" type="number" min={1} max={3} required defaultValue={2} /></label>
              <div className="course-actions"><button type="submit">บันทึกรายวิชา</button><button type="button" className="secondary" onClick={() => setCreating(false)}>ยกเลิก</button></div>
            </fieldset>
          </form>
        </section>
      )}

      {courses && courses.length > 1 && (
        <nav className="course-tabs" aria-label="รายวิชา">
          {courses.map((c) => (
            <Link key={c.id} href={`/instructor/courses?course=${c.id}`} aria-current={c.id === selectedId ? "page" : undefined}>
              {c.code} · {c.semester}/{c.academic_year}
            </Link>
          ))}
        </nav>
      )}

      {courses?.length === 0 && (
        <section className="course-panel course-empty">
          ยังไม่มีรายวิชา{user.role === "admin" ? " — กด “+ สร้างรายวิชา” เพื่อเริ่มต้น" : " — รอผู้ดูแลระบบสร้างรายวิชา"}
        </section>
      )}

      {course && (
        <>
          <section className="course-sheet-summary">
            <span>นักศึกษา<strong>{students.length}</strong></span>
            <span>ห้องเรียน<strong>{course.cohorts.length}</strong></span>
            <span>กลุ่ม<strong>{groupCount}</strong></span>
            <span className={ungrouped ? "needs-attention" : ""}>ยังไม่จัดกลุ่ม<strong>{ungrouped}</strong></span>
          </section>

          <RosterImport courseId={course.id} onImported={() => { loadCourse(); loadCourses(); }} />

          {course.cohorts.length > 0 && (
            <section className="classroom-picker" aria-labelledby="classroom-title">
              <div className="classroom-picker-heading">
                <p className="card-label">SELECT CLASSROOM</p>
                <h3 id="classroom-title">เลือกห้องเรียน</h3>
                <p>เลือกห้องเพื่อดูนักศึกษา จัดกลุ่ม และกำหนดอาจารย์ผู้รับผิดชอบ</p>
              </div>
              <div className="classroom-picker-grid">
                {course.cohorts.map((c) => (
                  <Link className="classroom-choice-link" key={c.id} href={`/instructor/students?course=${course.id}&cohort=${c.id}`}>
                    <span>{c.name}</span>
                    <small>นักศึกษา {c.students.length} คน · {c.groups.length} กลุ่ม</small>
                    <b>จัดกลุ่ม →</b>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function RosterImport({ courseId, onImported }: { courseId: string; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(chosen: File, dryRun: boolean) {
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    body.append("file", chosen);
    try {
      const report = await api<ImportReport>(`/courses/${courseId}/import?dry_run=${dryRun}`, { method: "POST", body });
      if (dryRun) setPreview(report);
      else {
        setPreview(null);
        setFile(null);
        setMessage({ text: `นำเข้าแล้ว: บัญชีใหม่ ${report.new_accounts} บัญชี · บัญชีเดิม ${report.existing_accounts} บัญชี` });
        onImported();
      }
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="course-panel course-import-preview">
      <div className="course-editor-heading">
        <div>
          <p className="card-label">IMPORT ROSTER</p>
          <h3>นำเข้ารายชื่อจาก Excel</h3>
          <p className="course-hint">
            ไฟล์ .xlsx ของภาควิชา: แผ่นงานรายชื่อ (เช่น CED-2DERA) และแผ่นงาน “แบ่งกลุ่ม …” · นักศึกษาใหม่ได้บัญชี s&lt;รหัส&gt;@email.kmutnb.ac.th
            รหัสผ่านเริ่มต้นคือรหัสนักศึกษา · นำเข้าซ้ำได้ ระบบไม่สร้างบัญชีซ้ำ
          </p>
        </div>
        <label className="solid-link" style={{ cursor: "pointer", whiteSpace: "nowrap" }}>
          {file ? "เปลี่ยนไฟล์" : "เลือกไฟล์ Excel"}
          <input className="course-file-input" type="file" accept=".xlsx" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; setFile(f); setPreview(null); if (f) send(f, true); }} />
        </label>
      </div>
      {busy && <p className="course-hint">กำลังอ่านไฟล์…</p>}
      {preview && file && (
        <>
          <p className="form-message">ผลตรวจไฟล์ <b>{file.name}</b> (ยังไม่บันทึก): บัญชีใหม่ {preview.new_accounts} · บัญชีเดิม {preview.existing_accounts}</p>
          <div className="course-table-wrap">
            <table>
              <thead><tr><th>ห้องเรียน</th><th>นักศึกษา</th><th>กลุ่มในไฟล์</th><th>ยังไม่มีกลุ่ม</th></tr></thead>
              <tbody>
                {preview.cohorts.map((c) => (
                  <tr key={c.name}><td>{c.name}</td><td>{c.students}</td><td>{c.groups}</td><td>{c.ungrouped}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.warnings.map((w) => <p key={w} className="form-message is-error">{w}</p>)}
          <div className="course-actions">
            <button type="button" disabled={busy} onClick={() => send(file, false)}>ยืนยันนำเข้า</button>
            <button type="button" className="secondary" onClick={() => { setPreview(null); setFile(null); }}>ยกเลิก</button>
          </div>
        </>
      )}
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`}>{message.text}</p>}
    </section>
  );
}
