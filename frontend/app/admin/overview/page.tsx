"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type CourseSummary, type User } from "@/lib/api";

export default function Overview() {
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [instructors, setInstructors] = useState<User[]>([]);
  const [students, setStudents] = useState<User[]>([]);

  useEffect(() => {
    api<CourseSummary[]>("/courses").then(setCourses).catch(() => {});
    api<User[]>("/users?role=instructor").then(setInstructors).catch(() => {});
    api<User[]>("/users?role=student").then(setStudents).catch(() => {});
  }, []);

  const waiting = students.filter((s) => s.must_change_password && s.is_active).length;

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><p className="card-label">ADMIN BACK OFFICE</p><h2>หลังบ้านของระบบ</h2><p>จัดการรายวิชา บัญชีผู้ใช้ และการตั้งค่าที่ใช้ร่วมกันทั้งภาควิชา</p></div>
      </section>
      <section className="responsible-summary">
        <span>รายวิชา<strong>{courses.length}</strong></span>
        <span>อาจารย์<strong>{instructors.length}</strong></span>
        <span>นักศึกษา<strong>{students.length}</strong></span>
        <span className={waiting ? "needs-attention" : ""}>ยังไม่เคยเข้าระบบ<strong>{waiting}</strong></span>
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
