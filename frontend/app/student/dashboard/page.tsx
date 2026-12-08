"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/components/session";
import { api, type CourseSummary } from "@/lib/api";

const steps = [
  ["01", "แผนการสอน", "อัปโหลดแผนการสอน (PDF/DOCX) ให้ระบบแยกขั้น M-I-A-P"],
  ["02", "คลิปการสอน", "ส่งลิงก์ YouTube ของการฝึกสอนแต่ละครั้ง"],
  ["03", "ผลวิเคราะห์", "ดูการเปรียบเทียบแผนกับการสอนจริงบนไทม์ไลน์"],
  ["04", "คะแนนและ Feedback", "ดูความเห็นรายสัปดาห์และคะแนนกลางภาค/ปลายภาค"],
];

export default function StudentDashboard() {
  const user = useUser();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  useEffect(() => { api<CourseSummary[]>("/courses").then(setCourses).catch(() => {}); }, []);

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><p className="card-label">WELCOME</p><h2>สวัสดี {user.full_name}</h2><p>รหัสนักศึกษา {user.student_number ?? "—"}</p></div>
      </section>
      <section className="course-sheet-summary">
        {courses.map((c) => <span key={c.id}>{c.code} {c.name}<strong>{c.semester}/{c.academic_year}</strong></span>)}
        {!courses.length && <span>ยังไม่ได้อยู่ในรายวิชาใด</span>}
      </section>
      <section className="classroom-picker">
        <div className="classroom-picker-heading"><p className="card-label">WORKFLOW</p><h3>ขั้นตอนการฝึกสอนในระบบ</h3><p>ส่วนเหล่านี้จะเปิดใช้ตามลำดับการพัฒนา</p></div>
        <div className="classroom-picker-grid">
          {steps.map(([n, title, text]) => (
            <div className="classroom-choice-link" key={n} style={{ minHeight: 140 }}>
              <span style={{ fontSize: 32 }}>{n}</span><small><b>{title}</b> — {text}</small><b>เร็ว ๆ นี้</b>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
