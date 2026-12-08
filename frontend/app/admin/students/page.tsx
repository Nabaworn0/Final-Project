"use client";

import { useEffect, useState } from "react";
import { UserTable } from "@/components/user-table";
import { api, type User } from "@/lib/api";

export default function StudentsPage() {
  const [list, setList] = useState<User[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  const load = () => api<User[]>("/users?role=student").then((l) => { setList(l); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const q = query.trim().toLowerCase();
  const shown = q ? (list ?? []).filter((u) => `${u.full_name} ${u.student_number ?? ""} ${u.email}`.toLowerCase().includes(q)) : list ?? [];

  return (
    <div className="course-workspace">
      <section className="course-sheet-heading">
        <div><p className="card-label">STUDENT ACCOUNTS</p><h2>บัญชีนักศึกษา</h2><p>บัญชีถูกสร้างอัตโนมัติจากการนำเข้า Excel · รีเซ็ตรหัสผ่านจะกลับเป็นรหัสนักศึกษา 13 หลัก</p></div>
      </section>
      {error && <p className="form-message is-error" role="alert">โหลดข้อมูลไม่สำเร็จ: {error} <button type="button" className="danger-link" onClick={load}>ลองใหม่</button></p>}
      <section className="course-panel">
        <label style={{ display: "grid", gap: 6, fontSize: 14, fontWeight: 600 }}>ค้นหา
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ชื่อ รหัสนักศึกษา หรืออีเมล" />
        </label>
      </section>
      <UserTable title={q ? `ผลการค้นหา` : "นักศึกษาทั้งหมด"} users={shown} loading={list === null && !error} onChange={load}
        columns={[
          { label: "รหัสนักศึกษา", value: (u) => u.student_number ?? "—" },
          { label: "ชื่อ-สกุล", value: (u) => u.full_name },
          { label: "อีเมล", value: (u) => u.email },
        ]} />
    </div>
  );
}
