"use client";

import { useEffect, useState } from "react";
import { UserTable } from "@/components/user-table";
import { api, type User } from "@/lib/api";

export default function InstructorsPage() {
  const [list, setList] = useState<User[] | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const load = () => api<User[]>("/users?role=instructor").then(setList).catch((e) => setMessage({ text: e.message, error: true }));
  useEffect(() => { load(); }, []);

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
        <div><p className="card-label">INSTRUCTOR ACCOUNTS</p><h2>บัญชีอาจารย์</h2><p>สร้างบัญชีให้อาจารย์นิเทศก์ รีเซ็ตรหัสผ่าน หรือระงับบัญชี</p></div>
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
      <UserTable title="อาจารย์ทั้งหมด" users={list ?? []} loading={list === null} onChange={load}
        columns={[{ label: "ชื่อ-สกุล", value: (u) => u.full_name }, { label: "อีเมล", value: (u) => u.email }]} />
    </div>
  );
}
