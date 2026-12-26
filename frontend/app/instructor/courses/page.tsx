"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { FileSpreadsheet, Plus, Download } from "lucide-react";
import { AttendanceSheetView } from "@/components/attendance-sheet";
import { useRoom } from "@/components/chosen-room";
import { CohortBar } from "@/components/cohort-bar";
import { CourseCards, CourseFields } from "@/components/course-cards";
import { Modal } from "@/components/modal";
import { api, type CourseSummary, type ImportReport } from "@/lib/api";

export default function Page() {
  return <Suspense><CoursesWorkspace /></Suspense>;
}

/** The rooms of the newest term (or of ?course); opening one makes it the room of every menu.
 *  The bare address goes straight to the room in use; "ย้อนกลับ" leaves that room and leads to the list. */
function CoursesWorkspace() {
  const params = useSearchParams();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");
  const room = params.get("room");
  // the newest term's course unless one is chosen; ?courses shows the course cards
  const picking = params.has("courses") || courses?.length === 0;
  const courseId = picking ? null : params.get("course") ?? courses?.[0]?.id ?? null;

  const router = useRouter();
  const { room: inUse, choose } = useRoom();
  const resume = !room && !params.has("course") && !params.has("courses") ? inUse : null;
  useEffect(() => {
    if (resume) router.replace(`/instructor/courses?course=${resume.courseId}&room=${encodeURIComponent(resume.name)}`);
  }, [resume, router]);
  // looking at the list means no room is chosen, so the other menus ask for one again
  const listing = !room && !resume;
  useEffect(() => { if (listing) choose(null); }, [listing, choose]);

  const loadCourses = useCallback(() => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)), []);
  useEffect(() => { loadCourses(); }, [loadCourses]);

  const course = courses?.find((c) => c.id === courseId);
  if (resume) return <p className="muted">กำลังโหลด…</p>;
  return (
    <div className="course-workspace">
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {courses === null && !error && <p className="muted">กำลังโหลด…</p>}
      {courses && picking && <CourseList courses={courses} onCreated={loadCourses} />}
      {courses && courseId && !course && <p className="form-message is-error" role="alert">ไม่พบรายวิชานี้ · <Link href="/instructor/courses">กลับไปเลือกรายวิชา</Link></p>}
      {course && !room && <CohortBar courseId={course.id} onChanged={loadCourses} />}
      {course && room && <AttendanceSheetView courseId={course.id} room={room} onRemoved={loadCourses}
        tools={(cohortId, reload) => <RoomImport courseId={course.id} cohortId={cohortId} room={room} onImported={() => { reload(); loadCourses(); }} />} />}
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
      <CourseCards courses={courses} hrefFor={(id) => `/instructor/courses?course=${id}`} onChanged={onCreated}>
        <button type="button" className="course-card is-new" onClick={() => { setCreating(true); setError(""); }}>
          <Plus size={28} aria-hidden /><span>สร้างรายวิชา</span>
        </button>
      </CourseCards>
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

/** "นำเข้า Excel" inside a room: fills only this room from the roster file. */
function RoomImport({ courseId, cohortId, room, onImported }: { courseId: string; cohortId: string; room: string; onImported: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="cohort-add is-import" onClick={() => setOpen(true)}><FileSpreadsheet size={16} aria-hidden /> นำเข้า Excel</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`นำเข้ารายชื่อห้อง ${room}`} wide>
        <RosterImport courseId={courseId} cohortId={cohortId} room={room} onImported={onImported} />
      </Modal>
    </>
  );
}

function RosterImport({ courseId, cohortId, room, onImported }: { courseId: string; cohortId: string; room: string; onImported: () => void }) {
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
      const report = await api<ImportReport>(`/courses/${courseId}/import?dry_run=${dryRun}&cohort=${cohortId}`, { method: "POST", body });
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
            เลือกไฟล์ <b>รายชื่อนักศึกษาลงทะเบียน</b> (repclasslist.xlsx) ที่ดาวน์โหลดจากเว็บไซต์ได้เลย ไม่ต้องแก้ไฟล์
            · หรือไฟล์ของภาควิชาที่มีแผ่นงานชื่อ “{room}”
          </p>
          <p className="course-hint">
            นักศึกษาใหม่ได้บัญชี s&lt;เลขประจำตัว&gt;@email.kmutnb.ac.th รหัสผ่านเริ่มต้นคือเลขประจำตัว · นำเข้าซ้ำได้ ไม่สร้างบัญชีซ้ำ
          </p>
        </div>
        <a className="ghost-link roster-template-link" href="/templates/roster-template.xlsx" download="แม่แบบรายชื่อนักศึกษา.xlsx">
          <Download size={16} aria-hidden /> ดาวน์โหลดแม่แบบ
        </a>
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
          {preview.warnings.map((w) => <p key={w} className="form-message is-warn">{w}</p>)}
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
