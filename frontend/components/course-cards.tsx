"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, type CourseSummary } from "@/lib/api";

/**
 * One card per course, newest term first (the API's order): the first step of every instructor menu,
 * before its rooms. `tools` adds buttons to a card's corner; `children` go after the last card.
 */
export function CourseCards({ hrefFor, courses: given, tools, children }: {
  hrefFor: (courseId: string) => string;
  courses?: CourseSummary[];
  tools?: (course: CourseSummary) => ReactNode;
  children?: ReactNode;
}) {
  const [loaded, setLoaded] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!given) api<CourseSummary[]>("/courses").then(setLoaded).catch((e) => setError(e.message));
  }, [given]);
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
          {tools && <div className="card-tools">{tools(c)}</div>}
        </div>
      ))}
      {children}
      {courses.length === 0 && !children && <p className="muted">ยังไม่มีรายวิชา</p>}
    </div>
  );
}
