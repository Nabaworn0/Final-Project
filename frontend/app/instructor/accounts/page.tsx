"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/components/session";
import { api, type User } from "@/lib/api";

export default function AccountsPage() {
  const me = useUser();
  const [list, setList] = useState<User[]>([]);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const load = () => api<User[]>("/users?role=instructor").then(setList).catch((e) => setMessage({ text: e.message, error: true }));
  useEffect(() => { load(); }, []);

  if (me.role !== "admin") return <section className="course-panel course-empty">เฉพาะผู้ดูแลระบบ</section>;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    setMessage(null);
    try {
      const user = await api<User>("/users/instructors", { method: "POST", json: Object.fromEntries(new FormData(formEl)) });
      setMessage({ text: `สร้างบัญชี ${user.email} แล้ว — แจ้งรหัสผ่านเริ่มต้นให้อาจารย์ ระบบจะให้เปลี่ยนเมื่อเข้าครั้งแรก` });
      formEl.reset();
      load();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><p className="card-label">INSTRUCTOR ACCOUNTS</p><h2>บัญชีอาจารย์</h2><p>สร้างบัญชีให้อาจารย์นิเทศก์ก่อนมอบหมายกลุ่มและกรรมการ</p></div>
      </section>
      <section className="course-sheet-editor">
        <div className="course-editor-heading"><div><p className="card-label">NEW ACCOUNT</p><h3>เพิ่มอาจารย์</h3></div></div>
        <form onSubmit={onSubmit}>
          <fieldset className="course-fields">
            <label>ชื่อ-สกุล<input name="full_name" required /></label>
            <label>อีเมล<input name="email" type="email" required /></label>
            <label className="course-wide">รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัว)<input name="initial_password" minLength={8} required autoComplete="off" /></label>
            <div className="course-actions"><button type="submit">สร้างบัญชี</button></div>
          </fieldset>
        </form>
      </section>
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`}>{message.text}</p>}
      <section className="weekly-student-table">
        <div className="weekly-table-heading"><h3>อาจารย์ทั้งหมด</h3><span>{list.length} คน</span></div>
        <div className="course-table-wrap">
          <table>
            <thead><tr><th>ลำดับ</th><th>ชื่อ-สกุล</th><th>อีเมล</th><th>สถานะ</th></tr></thead>
            <tbody>
              {list.map((u, i) => (
                <tr key={u.id}>
                  <td>{i + 1}</td><td>{u.full_name}</td><td>{u.email}</td>
                  <td><span className={`feedback-status ${u.must_change_password ? "" : "has-feedback"}`}>{u.must_change_password ? "ยังไม่เข้าระบบ" : "ใช้งานแล้ว"}</span></td>
                </tr>
              ))}
              {!list.length && <tr><td className="sheet-empty-cell" colSpan={4}>ยังไม่มีบัญชีอาจารย์</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
