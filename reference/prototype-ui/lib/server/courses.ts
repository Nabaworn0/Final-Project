// TEMPORARY mock course data so instructor pages render.
import type { Course, CourseActor, CoursePerson, CourseRoom, CourseWorkspace, RoomMembership } from "@/features/instructor/courses/types";
import { CourseError } from "./course-store";

const COURSE: Course = { id: "course-demo", code: "040223xxx", name: "ฝึกปฏิบัติการสอน (ข้อมูลตัวอย่าง)", academicYear: 2569, semester: "2", ownerId: "instructor-demo" };

const STUDENTS: CoursePerson[] = Array.from({ length: 6 }, (_, i) => ({
  id: `student-${i + 1}`, courseId: COURSE.id, role: "student",
  fullName: `นักศึกษาตัวอย่าง ${i + 1}`, email: `s68020415101${i + 10}@email.kmutnb.ac.th`,
  studentNumber: `68020415101${i + 10}`, cohort: i < 3 ? "CED-A" : "CED-B",
}));

const INSTRUCTORS: CoursePerson[] = [
  { id: "instructor-demo", courseId: COURSE.id, role: "instructor", fullName: "อาจารย์ ทดลองระบบ", email: "instructor@email.kmutnb.ac.th", studentNumber: null, cohort: null },
  { id: "instructor-2", courseId: COURSE.id, role: "instructor", fullName: "อาจารย์ผู้ประเมิน 2", email: "instructor2@email.kmutnb.ac.th", studentNumber: null, cohort: null },
];

const ROOMS: CourseRoom[] = [
  { id: "room-a", courseId: COURSE.id, name: "ห้อง 1", phase: "before_midterm", instructorId: "instructor-demo", cohort: "CED-A" },
  { id: "room-b", courseId: COURSE.id, name: "ห้อง 2", phase: "before_midterm", instructorId: "instructor-2", cohort: "CED-B" },
];

const MEMBERSHIPS: RoomMembership[] = STUDENTS.map((s) => ({
  id: `m-${s.id}`, courseId: COURSE.id, studentId: s.id, roomId: s.cohort === "CED-A" ? "room-a" : "room-b", phase: "before_midterm",
}));

export function courseStore() {
  return {
    async listCourses(_actor: CourseActor): Promise<Course[]> { return [COURSE]; },
    async workspace(_actor: CourseActor, courseId: string): Promise<CourseWorkspace> {
      if (courseId !== COURSE.id) throw new CourseError("ไม่พบรายวิชา");
      return { course: COURSE, people: [...INSTRUCTORS, ...STUDENTS], rooms: ROOMS, memberships: MEMBERSHIPS, canManage: true };
    },
  };
}
