"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";

const roles: Role[] = ["instructor", "admin"];

const nav: NavItem[] = [
  { href: "/instructor/courses", label: "รายวิชาและรายชื่อ" },
  { href: "/instructor/students", label: "จัดกลุ่มและอาจารย์" },
  { href: "/instructor/lesson-plans", label: "แผนการสอนนักศึกษา" },
  { href: "/instructor/weekly", label: "ซ้อมสอนรายสัปดาห์" },
  { href: "/instructor/exams/midterm", label: "สอบกลางภาค" },
  { href: "/instructor/exams/final", label: "สอบปลายภาค" },
  { href: "/instructor/progress", label: "พัฒนาการและ Feedback" },
  { href: "/instructor/evaluator-comparison", label: "เปรียบเทียบกรรมการ" },
];

const titles = {
  "/instructor/courses": "รายวิชาและรายชื่อ",
  "/instructor/students": "จัดกลุ่มและอาจารย์",
  "/instructor/lesson-plans": "แผนการสอนนักศึกษา",
  "/instructor/weekly": "ซ้อมสอนรายสัปดาห์",
  "/instructor/exams/midterm": "สอบกลางภาค",
  "/instructor/exams/final": "สอบปลายภาค",
  "/instructor/progress": "พัฒนาการและ Feedback",
  "/instructor/evaluator-comparison": "เปรียบเทียบคะแนนระหว่างกรรมการ",
};

export default function InstructorLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="INSTRUCTOR" roles={roles} nav={nav} home="/instructor/courses" homeLabel="เปลี่ยนรหัสผ่าน ↗" titles={titles}>{children}</WorkspaceShell>;
}
