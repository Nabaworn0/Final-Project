"use client";

import { useParams } from "next/navigation";
import { TeachingSessionView } from "@/components/teaching-session-view";

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <TeachingSessionView id={id} listHref="/student/teaching-sessions" planBase="/student/lesson-plans" isOwner />;
}
