"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";
import { BookOpen, Cpu, GraduationCap, LayoutDashboard, ListChecks, Presentation, UserCog } from "lucide-react";

const roles: Role[] = ["admin"];

const nav: NavItem[] = [
  { href: "/admin/overview", label: "ภาพรวมระบบ", icon: LayoutDashboard },
  { href: "/admin/courses", label: "รายวิชา", icon: BookOpen },
  { href: "/admin/instructors", label: "บัญชีอาจารย์", icon: UserCog },
  { href: "/admin/students", label: "บัญชีนักศึกษา", icon: GraduationCap },
  { href: "/admin/rubrics", label: "เกณฑ์รูบริก", icon: ListChecks },
  { href: "/admin/ai", label: "ตั้งค่า AI", icon: Cpu },
  { href: "/instructor/courses", label: "พื้นที่อาจารย์ ↗", icon: Presentation },
];

const titles = {
  "/admin/overview": "ภาพรวมระบบ",
  "/admin/courses": "รายวิชา",
  "/admin/instructors": "บัญชีอาจารย์",
  "/admin/students": "บัญชีนักศึกษา",
  "/admin/rubrics": "เกณฑ์รูบริก",
  "/admin/ai": "ตั้งค่า AI",
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="ADMIN" roles={roles} nav={nav} home="/admin/overview" homeLabel="เปลี่ยนรหัสผ่าน ↗" titles={titles}>{children}</WorkspaceShell>;
}
