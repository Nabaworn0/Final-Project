"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FileText } from "lucide-react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { askConfirm } from "@/components/confirm-dialog";
import { CourseCards, CourseWait, useCourseChoice } from "@/components/course-cards";
import { Modal } from "@/components/modal";
import { useUser } from "@/components/session";
import { Mark, StudentList, groupLabel } from "@/components/student-list";
import { api, thaiDate, type PracticeStudent, type WeeklyStudent } from "@/lib/api";

const WEEKS = 16;
// the parts of a comment, kept as headings inside its text; "note" is whatever stands before the first heading
const PARTS = [
  { key: "good", label: "สิ่งที่ทำได้ดี", hint: "เช่น ยกตัวอย่างชัดเจน เสียงดังฟังชัด" },
  { key: "improve", label: "สิ่งที่ควรปรับ", hint: "เช่น ขั้นนำใช้เวลานานเกินไป" },
  { key: "goal", label: "เป้าหมายครั้งถัดไป", hint: "เช่น คุมเวลาขั้นนำไม่เกิน 5 นาที" },
] as const;
const MAX = 4000;
type Parts = Record<"note" | (typeof PARTS)[number]["key"], string>;

function toParts(comment: string): Parts {
  const parts: Parts = { note: "", good: "", improve: "", goal: "" };
  let at: keyof Parts = "note";
  for (const line of comment.split("\n")) {
    const heading = PARTS.find((p) => line.trim() === `${p.label}:`);
    if (heading) at = heading.key;
    else parts[at] += `${line}\n`;
  }
  return Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.trim()])) as Parts;
}
function toComment(parts: Parts) {
  return [parts.note.trim(), ...PARTS.map((p) => parts[p.key].trim() && `${p.label}:\n${parts[p.key].trim()}`)].filter(Boolean).join("\n\n");
}

export default function Page() {
  return <Suspense><Weekly /></Suspense>;
}

/** Weekly teaching practice: pick the week, then for each student of the instructor's own group open
 * their lesson plan and write the week's feedback (no score). Attendance is taken in the รายชื่อ menu. */
function Weekly() {
  const user = useUser();
  const params = useSearchParams();
  const choice = useCourseChoice();
  const courseId = choice.courseId;
  const room = params.get("room");
  const [students, setStudents] = useState<WeeklyStudent[] | null>(null);
  const [plans, setPlans] = useState<PracticeStudent[]>([]);
  const [picked, setPicked] = useState<{ room: string | null; week: number } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => api<WeeklyStudent[]>("/weekly-feedback/students").then(setStudents).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (courseId) api<PracticeStudent[]>(`/courses/${courseId}/practice-activity`).then(setPlans).catch(() => {});
  }, [courseId]);
  const roomHref = (r: string | null) => `/instructor/weekly?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;
  if (choice.picking) return <div className="course-workspace"><CourseCards hrefFor={(id) => `/instructor/weekly?course=${id}`} /></div>;
  if (!courseId) return <CourseWait error={choice.error} />;

  const mine = (students ?? []).filter((s) => s.course_id === courseId && room && sameRoom(s.cohort, room)).sort((a, b) => a.seq - b.seq);
  // opens on the latest week with feedback, or the one after it once every student has theirs
  const latest = Math.max(0, ...mine.flatMap((s) => s.feedback.map((f) => f.week)));
  const finished = mine.every((s) => s.feedback.some((f) => f.week === latest));
  const week = picked?.room === room ? picked.week : Math.min(WEEKS, Math.max(1, finished ? latest + 1 : latest));
  const has = (s: WeeklyStudent, w = week) => s.feedback.some((f) => f.week === w);
  // older feedback may be from a later week than the strip normally shows
  const weeks = Math.max(WEEKS, latest);
  const open = mine.find((s) => s.enrollment_id === openId) ?? null;
  const openAt = open ? mine.indexOf(open) : -1;
  const next = open ? [...mine.slice(openAt + 1), ...mine.slice(0, openAt)].find((s) => !has(s)) : undefined;

  function pickWeek(w: number) {
    setPicked({ room, week: w });
  }
  // the week stays put while a student is open, also after saving the last feedback of the week
  function openStudent(id: string) {
    pickWeek(week);
    setOpenId(id);
  }

  return (
    <div className="course-workspace">
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick="ดูและเขียน Feedback" />
      {error && <div className="login-error" role="alert">{error}</div>}
      {room && students === null && !error && <p className="muted">กำลังโหลด…</p>}
      {room && students && mine.length === 0 && (
        <section className="soft-empty">
          <h3>ยังไม่มีนักศึกษาในกลุ่มที่คุณดูแลในห้องนี้</h3>
          <p>หน้านี้แสดงเฉพาะนักศึกษาของอาจารย์ประจำกลุ่ม ตั้งอาจารย์ประจำกลุ่มได้ที่เมนูจัดกลุ่ม</p>
          <Link className="soft-button" href={`/instructor/students?course=${courseId}&room=${encodeURIComponent(room)}`}>ไปที่จัดกลุ่ม</Link>
        </section>
      )}
      {room && mine.length > 0 && (
        <>
          <WeekStrip week={week}>
            {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
              <button key={w} type="button" aria-pressed={w === week} className={w === week ? "is-on" : ""} onClick={() => pickWeek(w)}>
                <small>สัปดาห์</small>{w}
                <small>{mine.filter((s) => has(s, w)).length}/{mine.length}</small>
              </button>
            ))}
          </WeekStrip>
          <StudentList students={mine} room={room} onOpen={(s) => openStudent(s.enrollment_id)}
            filters={[
              { label: "ให้ Feedback แล้ว", test: (s) => has(s) },
              { label: "ยังไม่ให้ Feedback", test: (s) => !has(s) },
            ]}
            searchLabel="ค้นหาชื่อ รหัส หรือข้อความใน Feedback" searchIn={(s) => s.feedback.map((f) => f.comment)} emptyText="ห้องนี้ไม่มีนักศึกษาในกลุ่มที่คุณดูแล"
            columns={[
              {
                head: `Feedback สัปดาห์ที่ ${week}`,
                cell: (s) => {
                  const f = s.feedback.find((x) => x.week === week);
                  return f ? <><Mark kind="ok">ให้แล้ว</Mark><small className="plan-list-title">{f.comment}</small></> : <Mark kind="none">ยังไม่ให้</Mark>;
                },
              },
            ]} />
        </>
      )}
      {open && (
        <PracticeDialog key={`${open.enrollment_id}-${week}`} student={open} week={week} userId={user.id} canWrite={user.role === "instructor"}
          plans={plans.find((p) => p.enrollment_id === open.enrollment_id)?.plans ?? []}
          onWeek={pickWeek} onClose={() => setOpenId(null)} onSaved={load} onNext={next && (() => openStudent(next.enrollment_id))} />
      )}
    </div>
  );
}

/** Keeps the chosen week in sight in the scrolling strip. */
function WeekStrip({ week, children }: { week: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>(".is-on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [week]);
  return <div className="attendance-weeks" ref={ref} role="group" aria-label="สัปดาห์">{children}</div>;
}

function PracticeDialog({ student, week, userId, canWrite, plans, onWeek, onClose, onSaved, onNext }: {
  student: WeeklyStudent; week: number; userId: string; canWrite: boolean; plans: PracticeStudent["plans"];
  onWeek: (w: number) => void; onClose: () => void; onSaved: () => Promise<void>;
  /** opens the next student still without feedback this week */
  onNext?: () => void;
}) {
  const existing = student.feedback.find((f) => f.week === week && f.instructor.id === userId);
  const [parts, setParts] = useState<Parts>(() => toParts(existing?.comment ?? ""));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const comment = toComment(parts);

  async function run(work: () => Promise<unknown>, done = "") {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(done);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const goNext = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "next";
    if (comment.length > MAX) { setError(`Feedback ยาวเกิน ${MAX.toLocaleString("th-TH")} ตัวอักษร`); return; }
    const ok = await run(async () => {
      await api(`/weekly-feedback/${student.enrollment_id}/${week}`, { method: "PUT", json: { comment } });
      await onSaved();
    }, "บันทึกแล้ว");
    if (ok && goNext) onNext?.();
  }

  async function remove(w: number) {
    if (!(await askConfirm({ title: `ลบ Feedback สัปดาห์ที่ ${w}?`, permanent: true, confirmLabel: "ลบ" }))) return;
    const ok = await run(async () => {
      await api(`/weekly-feedback/${student.enrollment_id}/${w}`, { method: "DELETE" });
      await onSaved();
    }, "ลบแล้ว");
    if (ok && w === week) setParts(toParts(""));
  }

  return (
    <Modal open onClose={onClose} title={student.full_name} wide>
      <div className="plan-student practice-dialog">
        <p className="modal-note">{student.student_number ?? "—"} · {student.cohort} · {groupLabel(student)} · <strong>สัปดาห์ที่ {week}</strong></p>

        <div className="practice-line">
          <h3>แผนการสอน</h3>
          {plans.length === 0 ? <p className="muted">ยังไม่ส่งแผน</p> : (
            <div className="practice-plans">
              {plans.slice(0, 3).map((p) => (
                <a key={p.id} href={`/instructor/lesson-plans/${p.id}`} target="_blank" rel="noopener" title="เปิดในแท็บใหม่"><FileText size={16} aria-hidden /> {p.title}</a>
              ))}
              {plans.length > 3 && <small>และอีก {plans.length - 3} แผน</small>}
            </div>
          )}
        </div>

        {canWrite && (
          <form className="modal-form weekly-form" onSubmit={save}>
            <h3>{existing ? "แก้ไข Feedback" : "เขียน Feedback"}</h3>
            {PARTS.map((p) => (
              <label key={p.key}>{p.label}
                <textarea rows={2} maxLength={MAX} value={parts[p.key]} placeholder={p.hint} onChange={(e) => setParts({ ...parts, [p.key]: e.target.value })} />
              </label>
            ))}
            <label>ความเห็นเพิ่มเติม
              <textarea rows={2} maxLength={MAX} value={parts.note} onChange={(e) => setParts({ ...parts, note: e.target.value })} />
            </label>
            {error && <p className="form-message is-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <span className="practice-saved" aria-live="polite">{message}</span>
              {onNext && <button type="submit" value="next" className="secondary" disabled={pending || !comment}>บันทึกและไปคนถัดไป</button>}
              <button type="submit" value="stay" disabled={pending || !comment}>{pending ? "กำลังบันทึก…" : existing ? "บันทึกการแก้ไข" : "บันทึก Feedback"}</button>
            </div>
          </form>
        )}
        {!canWrite && error && <p className="form-message is-error" role="alert">{error}</p>}

        <div className="weekly-history">
          <h3>Feedback ที่ผ่านมา{student.feedback.length > 0 && ` (${student.feedback.length})`}</h3>
          {student.feedback.length === 0 && <p className="muted">ยังไม่มี</p>}
          {student.feedback.map((f) => (
            <article key={f.id}>
              <header><strong>สัปดาห์ที่ {f.week}</strong><span>{f.instructor.full_name} · {thaiDate(f.updated_at)}</span></header>
              <p>{f.comment}</p>
              {canWrite && f.instructor.id === userId && <div className="weekly-history-actions">
                {f.week !== week && <button type="button" onClick={() => onWeek(f.week)} disabled={pending}>แก้ไข</button>}
                <button type="button" onClick={() => remove(f.week)} disabled={pending}>ลบ</button>
              </div>}
            </article>
          ))}
        </div>
      </div>
    </Modal>
  );
}
