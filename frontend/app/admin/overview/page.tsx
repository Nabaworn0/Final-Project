"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, type CourseSummary, type User } from "@/lib/api";

export default function Overview() {
  const [data, setData] = useState<{ courses: CourseSummary[]; instructors: User[]; students: User[] } | null>(null);
  const [error, setError] = useState("");

  // Load all three together; a failed request shows an error instead of zeros.
  const load = useCallback(() => {
    Promise.all([
      api<CourseSummary[]>("/courses"),
      api<User[]>("/users?role=instructor"),
      api<User[]>("/users?role=student"),
    ]).then(([courses, instructors, students]) => { setData({ courses, instructors, students }); setError(""); })
      .catch((e) => { setData(null); setError(e.message); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const waiting = data?.students.filter((s) => s.must_change_password && s.is_active).length ?? 0;
  const count = (n: number | undefined) => (data ? n : "—");

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><p className="card-label">ADMIN BACK OFFICE</p><h2>หลังบ้านของระบบ</h2><p>จัดการรายวิชา บัญชีผู้ใช้ และการตั้งค่าที่ใช้ร่วมกันทั้งภาควิชา</p></div>
      </section>
      {error && (
        <p className="form-message is-error" role="alert">
          โหลดข้อมูลไม่สำเร็จ: {error} <button type="button" className="danger-link" onClick={load}>ลองใหม่</button>
        </p>
      )}
      <section className="responsible-summary" aria-busy={!data && !error}>
        <span>รายวิชา<strong>{count(data?.courses.length)}</strong></span>
        <span>อาจารย์<strong>{count(data?.instructors.length)}</strong></span>
        <span>นักศึกษา<strong>{count(data?.students.length)}</strong></span>
        <span className={waiting ? "needs-attention" : ""}>ยังไม่เคยเข้าระบบ<strong>{count(waiting)}</strong></span>
      </section>
      <section className="classroom-picker">
        <div className="classroom-picker-heading"><p className="card-label">QUICK ACTIONS</p><h3>งานของผู้ดูแลระบบ</h3></div>
        <div className="classroom-picker-grid">
          <Link className="classroom-choice-link" href="/admin/courses"><span style={{ fontSize: 34 }}>รายวิชา</span><small>สร้างรายวิชาและดูจำนวนนักศึกษา</small><b>เปิด →</b></Link>
          <Link className="classroom-choice-link" href="/admin/instructors"><span style={{ fontSize: 34 }}>อาจารย์</span><small>สร้างบัญชี รีเซ็ตรหัสผ่าน ระงับบัญชี</small><b>เปิด →</b></Link>
          <Link className="classroom-choice-link" href="/admin/students"><span style={{ fontSize: 34 }}>นักศึกษา</span><small>ค้นหา รีเซ็ตรหัสผ่านเป็นรหัสนักศึกษา ระงับบัญชี</small><b>เปิด →</b></Link>
          <Link className="classroom-choice-link" href="/instructor/courses"><span style={{ fontSize: 34 }}>พื้นที่อาจารย์</span><small>นำเข้า Excel จัดกลุ่ม และประเมิน แบบที่อาจารย์เห็น</small><b>ไปที่พื้นที่อาจารย์ ↗</b></Link>
        </div>
      </section>
    </div>
  );
}
