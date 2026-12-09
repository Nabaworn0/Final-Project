"use client";

import Link from "next/link";
import { useUser } from "@/components/session";

export default function ProfilePage() {
  const user = useUser();
  return (
    <div className="course-workspace">
      <section className="course-sheet-heading"><div><p className="card-label">PROFILE</p><h2>{user.full_name}</h2></div></section>
      <section className="responsible-summary">
        <span>รหัสนักศึกษา <strong>{user.student_number ?? "—"}</strong></span>
        <span>อีเมล <strong style={{ fontSize: 15 }}>{user.email}</strong></span>
        <span>บทบาท <strong>นักศึกษาฝึกสอน</strong></span>
        <span>รหัสผ่าน <strong><Link href="/change-password" style={{ fontSize: 15, textDecoration: "underline" }}>เปลี่ยนรหัสผ่าน</Link></strong></span>
      </section>
    </div>
  );
}
