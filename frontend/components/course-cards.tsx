"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DeleteButton, EditButton } from "@/components/item-actions";
import { api, type CourseSummary } from "@/lib/api";

/**
 * One card per course, newest term first (the API's order): the first step of every instructor menu,
 * before its rooms. Every card has a pencil and a bin; `children` go after the last card.
 */
export function CourseCards({ hrefFor, courses: given, onChanged, children }: {
  hrefFor: (courseId: string) => string;
  /** given by a page that already holds the list; it reloads it in `onChanged` */
  courses?: CourseSummary[];
  onChanged?: () => void;
  children?: ReactNode;
}) {
  const [loaded, setLoaded] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    if (!given) api<CourseSummary[]>("/courses").then(setLoaded).catch((e) => setError(e.message));
  }, [given]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); onChanged?.(); };
  const courses = given ?? loaded;

  if (error) return <p className="form-message is-error" role="alert">{error}</p>;
  if (!courses) return <p className="muted">กำลังโหลด…</p>;
  return (
    <div className="course-card-grid">
      {courses.map((c, n) => (
        <div className="course-card-wrap" key={c.id}>
          <Link className={`course-card tone-${n % 4}`} href={hrefFor(c.id)}>
            <small>ภาคเรียน {c.semester}/{c.academic_year}</small>
            <strong>{c.code}</strong>
            <span className="course-card-name">{c.name}</span>
            <span className="course-card-foot"><span>{c.cohort_count} ห้อง · {c.student_count} คน</span><b>ดูห้องเรียน →</b></span>
          </Link>
          <div className="card-tools">
            <EditButton what={`รายวิชา ${c.code}`} onDone={changed}
              save={(f) => api(`/courses/${c.id}`, { method: "PATCH", json: {
                code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) } })}>
              <CourseFields course={c} />
            </EditButton>
            <DeleteButton what={`รายวิชา ${c.code}`} onDone={changed}
              note={c.cohort_count ? `ห้องเรียนที่ว่าง ${c.cohort_count} ห้องในรายวิชานี้จะถูกลบด้วย และกู้คืนไม่ได้` : "กู้คืนไม่ได้"}
              blocked={c.student_count ? `รายวิชานี้มีนักศึกษา ${c.student_count} คน ผลประเมินและ Feedback ของนักศึกษาผูกกับรายวิชานี้ จึงลบได้เฉพาะรายวิชาที่ยังไม่มีนักศึกษา` : undefined}
              run={() => api(`/courses/${c.id}`, { method: "DELETE" })} />
          </div>
        </div>
      ))}
      {children}
      {courses.length === 0 && !children && <p className="muted">ยังไม่มีรายวิชา</p>}
    </div>
  );
}

/** The fields of a course, shared by the create and edit dialogs. */
export function CourseFields({ course }: { course?: CourseSummary }) {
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

/**
 * Which course a menu shows: the one in the address, else the newest term's. `?courses` (or having no
 * course at all) shows the course cards instead, to switch to another term.
 */
export function useCourseChoice() {
  const params = useSearchParams();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message)); }, []);
  const picking = params.has("courses") || courses?.length === 0;
  const courseId = picking ? null : params.get("course") ?? courses?.[0]?.id ?? null;
  return { courseId, picking, error };
}

/** What a menu shows while it works out its course. */
export function CourseWait({ error }: { error: string }) {
  return <div className="course-workspace">{error ? <p className="form-message is-error" role="alert">{error}</p> : <p className="muted">กำลังโหลด…</p>}</div>;
}
