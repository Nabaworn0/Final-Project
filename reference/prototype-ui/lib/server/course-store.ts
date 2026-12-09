// TEMPORARY mock.
import type { CourseActor } from "@/features/instructor/courses/types";

export class CourseError extends Error {
  constructor(message: string) { super(message); this.name = "CourseError"; }
}

export const canCreateCourse = (actor: CourseActor) => actor.role === "instructor";
