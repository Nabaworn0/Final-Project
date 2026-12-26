"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { WithRoom } from "@/components/chosen-room";
import { ExamOfRoom } from "@/components/exam-class";

export default function Page() {
  const { kind } = useParams<{ kind: string }>();
  if (kind !== "midterm" && kind !== "final") return <p className="login-error">ไม่พบหน้านี้</p>;
  return (
    <Suspense>
      <WithRoom>{(room) => <div className="course-workspace midterm-workspace"><ExamOfRoom key={kind} room={room} kind={kind} /></div>}</WithRoom>
    </Suspense>
  );
}
