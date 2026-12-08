"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";

const roles: Role[] = ["instructor", "admin"];

const nav: NavItem[] = [
  { href: "/instructor/courses", label: "ห้องเรียน" },
  { href: "/instructor/students", label: "อาจารย์ผู้รับผิดชอบ" },
  { href: "/instructor/lesson-plans", label: "แผนการสอนนักศึกษา" },
  { href: "/instructor/teaching-sessions", label: "คลิปฝึกสอน" },
  { href: "#weekly", label: "ซ้อมสอนรายสัปดาห์", soon: true },
  { href: "#midterm", label: "สอบกลางภาค", soon: true },
  { href: "#final", label: "สอบปลายภาค", soon: true },
  { href: "#evidence", label: "หลักฐานการสอน", soon: true },
  { href: "#progress", label: "พัฒนาการและ Feedback", soon: true },
];

const titles = {
  "/instructor/courses": "ห้องเรียน",
  "/instructor/students": "อาจารย์ผู้รับผิดชอบ",
  "/instructor/lesson-plans": "แผนการสอนนักศึกษา",
  "/instructor/teaching-sessions": "คลิปฝึกสอนของนักศึกษา",
};

export default function InstructorLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="INSTRUCTOR" roles={roles} nav={nav} home="/instructor/courses" homeLabel="เปลี่ยนรหัสผ่าน ↗" titles={titles}>{children}</WorkspaceShell>;
}
