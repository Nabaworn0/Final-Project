"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";
import { Award, ClipboardList, FileText, LayoutDashboard, Mic, User } from "lucide-react";

const roles: Role[] = ["student"];

const nav: NavItem[] = [
  { href: "/student/dashboard", label: "หน้าหลัก", icon: LayoutDashboard },
  { href: "/student/lesson-plans", label: "แผนการสอน", icon: FileText },
  { href: "/student/teaching-sessions", label: "การฝึกซ้อม", icon: Mic },
  { href: "/student/exams", label: "การสอบ", icon: ClipboardList },
  { href: "/student/results", label: "ผลการประเมิน", icon: Award },
  { href: "/student/profile", label: "โปรไฟล์", icon: User },
];

const titles = {
  "/student/dashboard": "พื้นที่เตรียมความพร้อมของนักศึกษา",
  "/student/profile": "ข้อมูลนักศึกษา",
  "/student/lesson-plans/upload": "อัปโหลดแผนการสอน",
  "/student/lesson-plans": "แผนการสอน",
  "/student/teaching-sessions/upload": "เพิ่มการซ้อมสอน",
  "/student/teaching-sessions": "การฝึกซ้อม",
  "/student/exams": "การสอบ",
  "/student/results": "ผลการประเมิน",
};

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="STUDENT" roles={roles} nav={nav} home="/student/dashboard" titles={titles}>{children}</WorkspaceShell>;
}
