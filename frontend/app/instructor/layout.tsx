"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";
import { CalendarDays, ClipboardCheck, ClipboardList, FileText, Scale, TrendingUp, UserCheck, Users } from "lucide-react";

const roles: Role[] = ["instructor", "admin"];

const nav: NavItem[] = [
  { href: "/instructor/courses", label: "รายชื่อ", icon: UserCheck },
  { href: "/instructor/students", label: "จัดกลุ่ม", icon: Users },
  { href: "/instructor/lesson-plans", label: "แผนการสอนนักศึกษา", icon: FileText },
  { href: "/instructor/weekly", label: "ซ้อมสอนรายสัปดาห์", icon: CalendarDays },
  { href: "/instructor/exams/midterm", label: "สอบกลางภาค", icon: ClipboardCheck },
  { href: "/instructor/exams/final", label: "สอบปลายภาค", icon: ClipboardList },
  { href: "/instructor/progress", label: "พัฒนาการและ Feedback", icon: TrendingUp },
  { href: "/instructor/evaluator-comparison", label: "เปรียบเทียบกรรมการ", icon: Scale },
];

const titles = {
  "/instructor/courses": "รายชื่อ",
  "/instructor/students": "จัดกลุ่ม",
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
