"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";

const roles: Role[] = ["instructor", "admin"];

const nav: NavItem[] = [
  { href: "/instructor/courses", label: "ห้องเรียน" },
  { href: "/instructor/students", label: "อาจารย์ผู้รับผิดชอบ" },
  { href: "/instructor/lesson-plans", label: "แผนการสอนนักศึกษา" },
  { href: "/instructor/weekly", label: "ซ้อมสอนรายสัปดาห์" },
  { href: "/instructor/exams/midterm", label: "สอบกลางภาค" },
  { href: "/instructor/exams/final", label: "สอบปลายภาค" },
  { href: "#evidence", label: "หลักฐานการสอน", soon: true },
  { href: "#progress", label: "พัฒนาการและ Feedback", soon: true },
];

const titles = {
  "/instructor/courses": "ห้องเรียน",
  "/instructor/students": "อาจารย์ผู้รับผิดชอบ",
  "/instructor/lesson-plans": "แผนการสอนนักศึกษา",
  "/instructor/weekly": "ซ้อมสอนรายสัปดาห์",
  "/instructor/exams/midterm": "สอบกลางภาค",
  "/instructor/exams/final": "สอบปลายภาค",
};

export default function InstructorLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="INSTRUCTOR" roles={roles} nav={nav} home="/instructor/courses" homeLabel="เปลี่ยนรหัสผ่าน ↗" titles={titles}>{children}</WorkspaceShell>;
}
