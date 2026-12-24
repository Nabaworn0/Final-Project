"use client";

import { useEffect, useState } from "react";
import { UserX } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { UserTable } from "@/components/user-table";
import { api, type User } from "@/lib/api";

export default function InstructorsPage() {
  const [list, setList] = useState<User[] | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const [requests, setRequests] = useState<User[]>([]);

  const load = () => {
    api<User[]>("/users?role=instructor").then(setList).catch((e) => setMessage({ text: e.message, error: true }));
    // staff who signed in through KMUTNB SSO and asked for instructor access
    api<User[]>("/users/access-requests").then(setRequests).catch(() => setRequests([]));
  };
  useEffect(() => { load(); }, []);

  async function decide(user: User, decision: "approve" | "reject") {
    if (decision === "reject" && !(await askConfirm({ title: "ปฏิเสธคำขอนี้?", target: user.full_name, tone: "warn", icon: UserX, confirmLabel: "ปฏิเสธคำขอ" }))) return;
    setMessage(null);
    try {
      await api(`/users/${user.id}/access-request/${decision}`, { method: "POST" });
      setMessage({ text: decision === "approve"
        ? `อนุมัติ ${user.full_name} แล้ว — เข้าสู่ระบบด้วย KMUTNB SSO ได้ทันที`
        : `ปฏิเสธคำขอของ ${user.full_name} แล้ว` });
      load();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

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
      {requests.length > 0 && (
        <section className="weekly-student-table access-requests">
          <div className="weekly-table-heading"><h3>คำขอสิทธิ์อาจารย์ (KMUTNB SSO)</h3><span>{requests.length} คำขอรออนุมัติ</span></div>
          <div className="course-table-wrap">
            <table>
              <thead><tr><th style={{ minWidth: 200 }}>ชื่อ-สกุล</th><th>อีเมล</th><th>จัดการ</th></tr></thead>
              <tbody>
                {requests.map((u) => (
                  <tr key={u.id}>
                    <td>{u.full_name}</td>
                    <td>{u.email}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="weekly-feedback-action" onClick={() => decide(u, "approve")}>อนุมัติ</button>{" "}
                      <button type="button" className="weekly-feedback-action" onClick={() => decide(u, "reject")}>ปฏิเสธ</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="course-sheet-editor">
        <div className="course-editor-heading"><div><h3>เพิ่มอาจารย์</h3></div></div>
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
