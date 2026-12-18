"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CohortBar, DeleteRoom, sameRoom } from "@/components/cohort-bar";
import { api, EXAM_LABEL, type CourseDetail, type CourseSummary, type ExamBoard, type ExamGroup, type ExamKind, type ImportReport, type Person } from "@/lib/api";

const ROUND: Record<ExamKind, string> = { midterm: "กลางภาค", final: "ปลายภาค" };

/** A student counts as evaluated once every committee member has sent a result. */
function progress(groups: ExamGroup[]) {
  const students = groups.flatMap((g) => g.students.map((s) => ({ s, need: g.committee.length })));
  return { done: students.filter(({ s, need }) => need > 0 && s.submitted_count >= need).length, total: students.length };
}

/** Two letters of a Thai or English name, past titles such as "อาจารย์" or "ผศ.ดร.". */
function initials(p: Person) {
  const name = p.full_name.replace(/^(?:(?:อาจารย์|อ\.|ผศ\.|รศ\.|ศ\.|ดร\.)\s*)+/, "").trim() || p.full_name;
  const letters = [...new Intl.Segmenter("th", { granularity: "grapheme" }).segment(name)].map((g) => g.segment).filter((g) => g.trim());
  return letters.slice(0, 2).join("");
}

function groupStatus(g: ExamGroup, kind: ExamKind) {
  const { done, total } = progress([g]);
  if (total === 0) return { tone: "is-empty", text: "ยังไม่มีนักศึกษาในกลุ่ม" };
  if (!g.instructor) return { tone: "is-alert", text: "ยังไม่มีอาจารย์ประจำกลุ่ม" };
  if (g.committee.length === 0) return { tone: "is-alert", text: `ยังไม่ตั้งกรรมการ${EXAM_LABEL[kind]}` };
  if (total > 0 && done === total) return { tone: "is-done", text: "ประเมินครบแล้ว" };
  return { tone: "is-pending", text: `ประเมินแล้ว ${done}/${total} คน` };
}

export default function Page() {
  return <Suspense><CoursesWorkspace /></Suspense>;
}

function CoursesWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<ExamKind>("midterm");
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [error, setError] = useState("");
  const selectedId = params.get("course") ?? courses?.[0]?.id;
  const room = params.get("room");
  const roomHref = (r: string | null) => `/instructor/courses?course=${selectedId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  const loadCourses = useCallback(() => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)), []);
  const loadCourse = useCallback(() => {
    if (selectedId) api<CourseDetail>(`/courses/${selectedId}`).then(setCourse).catch((e) => setError(e.message));
  }, [selectedId]);
  useEffect(() => { loadCourses(); }, [loadCourses]);
  useEffect(() => { loadCourse(); }, [loadCourse]);
  useEffect(() => {
    if (selectedId) api<ExamBoard>(`/courses/${selectedId}/exams/${kind}`).then(setBoard).catch((e) => setError(e.message));
  }, [selectedId, kind, course]);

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

  const roomGroups = board?.groups.filter((g) => !room || sameRoom(g.cohort, room)) ?? [];

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div>
          <h2>{course ? `${course.code} ${course.name}` : "รายวิชาและห้องเรียน"}</h2>
          <p>{course ? `ภาคเรียนที่ ${course.semester}/${course.academic_year} · นำเข้ารายชื่อจาก Excel แล้วเลือกห้องเรียนเพื่อจัดกลุ่ม` : "เลือกรายวิชาเพื่อดูและจัดการรายชื่อนักศึกษา"}</p>
        </div>
        {(
          <div className="course-sheet-actions">
            <button type="button" className="secondary" onClick={() => setCreating(!creating)}>+ สร้างรายวิชา</button>
          </div>
        )}
      </section>

      {error && <p className="form-message is-error" role="alert">{error}</p>}

      {creating && (
        <section className="course-sheet-editor">
          <div className="course-editor-heading">
            <div><h3>สร้างรายวิชา</h3></div>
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
        <nav className="course-tabs term-pills" aria-label="รายวิชา">
          {courses.map((c) => (
            <Link key={c.id} href={`/instructor/courses?course=${c.id}`} aria-current={c.id === selectedId ? "page" : undefined}>
              {c.code} · {c.semester}/{c.academic_year}
            </Link>
          ))}
        </nav>
      )}

      {courses?.length === 0 && (
        <section className="course-panel course-empty">
          ยังไม่มีรายวิชา — กด “+ สร้างรายวิชา” เพื่อเริ่มต้น
        </section>
      )}

      {course && (
        <>
          <section className="responsible-summary">
            <span>นักศึกษา<strong>{students.length}</strong></span>
            <span>ห้องเรียน<strong>{course.cohorts.length}</strong></span>
            <span>กลุ่ม<strong>{groupCount}</strong></span>
            <span className={ungrouped ? "needs-attention" : ""}>ยังไม่จัดกลุ่ม<strong>{ungrouped}</strong></span>
          </section>

          <RosterImport courseId={course.id} onImported={() => { loadCourse(); loadCourses(); }} />

          <CohortBar courseId={course.id} room={room} hrefFor={roomHref} onAdded={loadCourse} />

          {course.cohorts.length > 0 && (
            <section className="cohort-cards" aria-labelledby="classroom-title">
              <div className="card-section-heading">
                <h3 id="classroom-title">ห้องเรียน</h3>
                <p>กดห้องเพื่อดูรายชื่อนักศึกษา จัดกลุ่ม และกำหนดอาจารย์ผู้รับผิดชอบ</p>
              </div>
              <div className="cohort-card-grid">
                {course.cohorts.map((c, n) => ({ c, n })).filter(({ c }) => !room || sameRoom(c.name, room)).map(({ c, n }) => {
                  const groups = board?.course_id === course.id ? board.groups.filter((g) => g.cohort === c.name) : [];
                  const { done, total } = progress(groups);
                  return (
                    <div className="room-card" key={c.id}>
                      <Link className="cohort-card" href={`/instructor/students?course=${course.id}&room=${encodeURIComponent(c.name)}`}>
                        <span className={`cohort-icon tone-${n % 3}`} aria-hidden="true">{c.name.slice(0, 3)}</span>
                        <span className="cohort-card-title"><small>{c.students.length} คน · {c.groups.length} กลุ่ม</small><strong>{c.name}</strong></span>
                        <span className="cohort-progress">
                          <span><small>ประเมิน{ROUND[kind]}แล้ว</small><b>{board ? `${done}/${total}` : "…"}</b></span>
                          <i role="progressbar" aria-label={`ประเมิน${ROUND[kind]}แล้ว ${done} จาก ${total} คน`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
                            <i style={{ width: total ? `${(done / total) * 100}%` : 0 }} />
                          </i>
                        </span>
                        <span className="cohort-card-foot">
                          <span className="avatar-stack">
                            {c.groups.map((g) => g.instructor
                              ? <span key={g.id} className="avatar" title={`กลุ่ม ${g.number}: ${g.instructor.full_name}`}>{initials(g.instructor)}</span>
                              : <span key={g.id} className="avatar is-missing" title={`กลุ่ม ${g.number}: ยังไม่มีอาจารย์`}>?</span>)}
                          </span>
                          <b>ดูรายชื่อ →</b>
                        </span>
                      </Link>
                      <DeleteRoom cohort={c} onDeleted={() => { loadCourse(); loadCourses(); router.push(roomHref(null)); }} />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {board?.course_id === course.id && roomGroups.length > 0 && (
            <section className="group-cards" aria-labelledby="groups-title">
              <div className="card-section-heading is-row">
                <h3 id="groups-title">ทุกกลุ่ม</h3>
                <div className="round-toggle" role="group" aria-label="รอบสอบ">
                  {(["midterm", "final"] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{ROUND[k]}</button>
                  ))}
                </div>
              </div>
              <div className="group-card-grid">
                {roomGroups.map((g) => {
                  const st = groupStatus(g, kind);
                  return (
                    <Link key={g.group_id} className={`group-card ${st.tone}`} href={`/instructor/exams/${kind}?course=${course.id}&room=${encodeURIComponent(g.cohort)}`}>
                      <small>{g.cohort} · {g.students.length} คน</small>
                      <strong>กลุ่ม {g.number}</strong>
                      <span>ห้อง {g.room ?? "ยังไม่ระบุ"}{g.schedule ? ` · ${g.schedule}` : ""}</span>
                      <span>ประจำกลุ่ม: {g.instructor?.full_name ?? "ยังไม่มี"}</span>
                      <span className="group-status"><i aria-hidden="true" />{st.text}</span>
                    </Link>
                  );
                })}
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
