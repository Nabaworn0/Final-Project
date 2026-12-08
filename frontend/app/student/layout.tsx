"use client";

import { WorkspaceShell, type NavItem } from "@/components/workspace-shell";
import type { Role } from "@/lib/api";

const roles: Role[] = ["student"];

const nav: NavItem[] = [
  { href: "/student/dashboard", label: "หน้าหลัก" },
  { href: "/student/lesson-plans", label: "แผนการสอน" },
  { href: "#teaching", label: "วิเคราะห์การฝึกสอน", soon: true },
  { href: "#performance", label: "คะแนน", soon: true },
  { href: "/student/profile", label: "โปรไฟล์" },
];

const titles = {
  "/student/dashboard": "พื้นที่เตรียมความพร้อมของนักศึกษา",
  "/student/profile": "ข้อมูลนักศึกษา",
  "/student/lesson-plans/upload": "อัปโหลดแผนการสอน",
  "/student/lesson-plans": "แผนการสอน",
};

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell portal="STUDENT" roles={roles} nav={nav} home="/student/dashboard" homeLabel="เปลี่ยนรหัสผ่าน ↗" titles={titles}>{children}</WorkspaceShell>;
}
