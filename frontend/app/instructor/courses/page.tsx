"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ArrowLeft, FileSpreadsheet, Plus } from "lucide-react";
import { CohortBar } from "@/components/cohort-bar";
import { DeleteButton, EditButton } from "@/components/item-actions";
import { Modal } from "@/components/modal";
import { api, type CourseSummary, type ImportReport } from "@/lib/api";

export default function Page() {
  return <Suspense><CoursesWorkspace /></Suspense>;
}

/** First the courses, newest term first; open one to see its rooms. */
function CoursesWorkspace() {
  const params = useSearchParams();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");
  const courseId = params.get("course");

  const loadCourses = useCallback(() => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)), []);
  useEffect(() => { loadCourses(); }, [loadCourses]);

  const course = courses?.find((c) => c.id === courseId);
  return (
    <div className="course-workspace">
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {courses === null && !error && <p className="muted">กำลังโหลด…</p>}
      {courses && !courseId && <CourseList courses={courses} onCreated={loadCourses} />}
      {courses && courseId && !course && <p className="form-message is-error" role="alert">ไม่พบรายวิชานี้ · <Link href="/instructor/courses">กลับไปเลือกรายวิชา</Link></p>}
      {course && <CourseRooms course={course} onChanged={loadCourses} />}
    </div>
  );
}

function CourseList({ courses, onCreated }: { courses: CourseSummary[]; onCreated: () => void }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const created = await api<CourseSummary>("/courses", {
        method: "POST",
        json: { code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) },
      });
      setCreating(false);
      onCreated();
      router.push(`/instructor/courses?course=${created.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="course-card-grid">
        {courses.map((c, n) => (
          <div className="course-card-wrap" key={c.id}>
            <Link className={`course-card tone-${n % 4}`} href={`/instructor/courses?course=${c.id}`}>
              <small>ภาคเรียน {c.semester}/{c.academic_year}</small>
              <strong>{c.code}</strong>
              <span className="course-card-name">{c.name}</span>
              <span className="course-card-foot"><span>{c.cohort_count} ห้อง · {c.student_count} คน</span><b>ดูห้องเรียน →</b></span>
            </Link>
            <div className="card-tools">
              <EditButton what={`รายวิชา ${c.code}`} onDone={onCreated}
                save={(f) => api(`/courses/${c.id}`, { method: "PATCH", json: {
                  code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) } })}>
                <CourseFields course={c} />
              </EditButton>
              <DeleteButton what={`รายวิชา ${c.code}`} onDone={onCreated}
                note={c.cohort_count ? `ห้องเรียนที่ว่าง ${c.cohort_count} ห้องในรายวิชานี้จะถูกลบด้วย และกู้คืนไม่ได้` : "กู้คืนไม่ได้"}
                blocked={c.student_count ? `รายวิชานี้มีนักศึกษา ${c.student_count} คน ผลประเมินและ Feedback ของนักศึกษาผูกกับรายวิชานี้ จึงลบได้เฉพาะรายวิชาที่ยังไม่มีนักศึกษา` : undefined}
                run={() => api(`/courses/${c.id}`, { method: "DELETE" })} />
            </div>
          </div>
        ))}
        <button type="button" className="course-card is-new" onClick={() => { setCreating(true); setError(""); }}>
          <Plus size={28} aria-hidden /><span>สร้างรายวิชา</span>
        </button>
      </div>
      <Modal open={creating} onClose={() => setCreating(false)} title="สร้างรายวิชา">
        <form className="modal-form" onSubmit={onCreate}>
          <CourseFields />
          {error && <p className="form-message is-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setCreating(false)}>ยกเลิก</button>
            <button type="submit" disabled={busy}>{busy ? "กำลังสร้าง…" : "สร้างรายวิชา"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** The fields of a course, shared by the create and edit dialogs. */
function CourseFields({ course }: { course?: CourseSummary }) {
  return (
    <>
      <label>รหัสวิชา<input name="code" required autoFocus maxLength={40} defaultValue={course?.code} /></label>
      <label>ชื่อวิชา<input name="name" required maxLength={200} defaultValue={course?.name ?? "ฝึกปฏิบัติการสอน 1"} /></label>
      <div className="modal-form-row">
        <label>ปีการศึกษา (พ.ศ.)<input name="academic_year" type="number" min={2500} max={2700} required defaultValue={course?.academic_year ?? new Date().getFullYear() + 543} /></label>
        <label>ภาคเรียน<input name="semester" type="number" min={1} max={3} required defaultValue={course?.semester ?? 1} /></label>
      </div>
    </>
  );
}

function CourseRooms({ course, onChanged }: { course: CourseSummary; onChanged: () => void }) {
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);
  const here = `/instructor/courses?course=${course.id}`;

  return (
    <>
      <div className="course-crumb">
        <Link className="cohort-back" href="/instructor/courses"><ArrowLeft size={16} aria-hidden /> ทุกรายวิชา</Link>
        <span><strong>{course.code}</strong> {course.name} · ภาคเรียน {course.semester}/{course.academic_year}</span>
      </div>
      <CohortBar courseId={course.id} room={null} reload={reload} pick="ดูรายชื่อ"
        hrefFor={(r) => (r ? `/instructor/students?course=${course.id}&room=${encodeURIComponent(r)}` : here)}
        onAdded={onChanged} onDeleted={onChanged}
        actions={<button type="button" className="cohort-add is-import" onClick={() => setImporting(true)}><FileSpreadsheet size={16} aria-hidden /> นำเข้า Excel</button>} />
      <Modal open={importing} onClose={() => setImporting(false)} title="นำเข้ารายชื่อจาก Excel" wide>
        <RosterImport courseId={course.id} onImported={() => { setReload((n) => n + 1); onChanged(); }} />
      </Modal>
    </>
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
    <section className="course-import-preview">
      <div className="course-editor-heading">
        <div>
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
