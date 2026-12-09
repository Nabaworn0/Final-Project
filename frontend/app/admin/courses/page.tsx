"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type CourseSummary } from "@/lib/api";

export default function AdminCourses() {
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const load = () => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setMessage({ text: e.message, error: true }));
  useEffect(() => { load(); }, []);

  async function onCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const f = new FormData(formEl);
    setMessage(null);
    try {
      await api("/courses", {
        method: "POST",
        json: { code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) },
      });
      setMessage({ text: "สร้างรายวิชาแล้ว" });
      formEl.reset();
      setCreating(false);
      load();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><h2>รายวิชาทั้งหมด</h2><p>อาจารย์สร้างรายวิชาเองได้จากพื้นที่อาจารย์ ผู้ดูแลระบบเห็นทุกรายวิชา</p></div>
        <div className="course-sheet-actions"><button type="button" onClick={() => setCreating(!creating)}>{creating ? "ปิดฟอร์ม" : "+ สร้างรายวิชา"}</button></div>
      </section>
      {creating && <section className="course-sheet-editor">
        <div className="course-editor-heading"><div><h3>สร้างรายวิชา</h3></div></div>
        <form onSubmit={onCreate}>
          <fieldset className="course-fields">
            <label>รหัสวิชา<input name="code" required /></label>
            <label>ชื่อวิชา<input name="name" required defaultValue="ฝึกปฏิบัติการสอน 1" /></label>
            <label>ปีการศึกษา (พ.ศ.)<input name="academic_year" type="number" required defaultValue={2568} /></label>
            <label>ภาคเรียน<input name="semester" type="number" min={1} max={3} required defaultValue={2} /></label>
            <div className="course-actions"><button type="submit">บันทึกรายวิชา</button></div>
          </fieldset>
        </form>
      </section>}
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`}>{message.text}</p>}
      <section className="weekly-student-table">
        <div className="weekly-table-heading"><h3>รายวิชา</h3><span>{courses ? courses.length : "—"} รายวิชา</span></div>
        <div className="course-table-wrap">
          <table>
            <thead><tr><th>ลำดับ</th><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>ภาคเรียน</th><th>นักศึกษา</th><th></th></tr></thead>
            <tbody>
              {courses?.map((c, i) => (
                <tr key={c.id}>
                  <td>{i + 1}</td><td>{c.code}</td><td>{c.name}</td><td>{c.semester}/{c.academic_year}</td><td>{c.student_count}</td>
                  <td><Link className="weekly-student-name" href={`/instructor/courses?course=${c.id}`}>จัดการ ↗</Link></td>
                </tr>
              ))}
              {!courses?.length && <tr><td className="sheet-empty-cell" colSpan={6}>{courses ? "ยังไม่มีรายวิชา" : "กำลังโหลด…"}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
