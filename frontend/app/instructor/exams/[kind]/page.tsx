"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CohortBar, sameRoom } from "@/components/cohort-bar";
import { CourseCards, CourseWait, useCourseChoice } from "@/components/course-cards";
import { ExamClassView } from "@/components/exam-class";
import { api, EXAM_LABEL, type ExamBoard, type ExamKind } from "@/lib/api";

export default function Page() {
  return <Suspense><Board /></Suspense>;
}

function Board() {
  const { kind } = useParams<{ kind: ExamKind }>();
  const params = useSearchParams();
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [error, setError] = useState("");
  const choice = useCourseChoice();
  const courseId = choice.courseId;
  const room = params.get("room");
  const valid = kind === "midterm" || kind === "final";

  const load = useCallback(() => {
    if (courseId && valid) api<ExamBoard>(`/courses/${courseId}/exams/${kind}`).then(setBoard).catch((e) => setError(e.message));
  }, [courseId, kind, valid]);
  useEffect(() => { load(); }, [load]);

  if (!valid) return <p className="login-error">ไม่พบหน้านี้</p>;
  const current = board?.classes.find((c) => sameRoom(c.cohort, room));
  const roomHref = (r: string | null) => `/instructor/exams/${kind}?course=${courseId}${r ? `&room=${encodeURIComponent(r)}` : ""}`;

  if (choice.picking) return <div className="course-workspace"><CourseCards hrefFor={(id) => `/instructor/exams/${kind}?course=${id}`} /></div>;
  if (!courseId) return <CourseWait error={choice.error} />;

  return (
    <div className="course-workspace midterm-workspace">
      <section className="course-sheet-heading">
        
      </section>
      <CohortBar courseId={courseId} room={room} hrefFor={roomHref} pick={`ดู${EXAM_LABEL[kind]}`} />
      {error && <div className="login-error" role="alert">{error}</div>}
      {board === null && courseId && !error && <p className="muted">กำลังโหลด…</p>}
      {board && current && <ExamClassView key={current.cohort_id} board={board} klass={current} onChanged={load} />}
    </div>
  );
}
