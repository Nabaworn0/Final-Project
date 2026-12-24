"use client";

import { useState } from "react";
import { KeyRound, UserX } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, type User } from "@/lib/api";

/** Account list with reset-password and enable/disable actions (admin only). */
export function UserTable({ title, users, onChange, columns, loading = false }: {
  title: string;
  users: User[];
  loading?: boolean;
  onChange: () => void;
  columns: { label: string; value: (u: User) => React.ReactNode }[];
}) {
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  async function resetPassword(user: User) {
    let body = {};
    if (user.role === "student") {
      if (!(await askConfirm({
        title: "รีเซ็ตรหัสผ่าน?", target: user.full_name, tone: "warn", icon: KeyRound, confirmLabel: "รีเซ็ต",
        note: "รหัสผ่านจะกลับเป็นรหัสนักศึกษา และต้องตั้งรหัสใหม่เมื่อเข้าระบบ",
      }))) return;
    } else {
      const temp = prompt(`รหัสผ่านชั่วคราวใหม่ของ ${user.full_name} (อย่างน้อย 8 ตัว)`);
      if (!temp) return;
      body = { new_password: temp };
    }
    try {
      await api(`/users/${user.id}/reset-password`, { method: "POST", json: body });
      setMessage({ text: `รีเซ็ตรหัสผ่านของ ${user.full_name} แล้ว — ผู้ใช้ต้องตั้งรหัสใหม่เมื่อเข้าระบบ` });
      onChange();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  async function toggleActive(user: User) {
    if (user.is_active && !(await askConfirm({
      title: "ระงับบัญชีนี้?", target: user.full_name, tone: "warn", icon: UserX, confirmLabel: "ระงับบัญชี",
      note: "ผู้ใช้จะเข้าระบบไม่ได้จนกว่าจะเปิดใหม่",
    }))) return;
    try {
      await api(`/users/${user.id}`, { method: "PATCH", json: { is_active: !user.is_active } });
      onChange();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <>
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`}>{message.text}</p>}
      <section className="weekly-student-table">
        <div className="weekly-table-heading"><h3>{title}</h3><span>{loading ? "—" : users.length} บัญชี</span></div>
        <div className="course-table-wrap">
          <table>
            <thead>
              <tr><th>ลำดับ</th>{columns.map((c) => <th key={c.label}>{c.label}</th>)}<th>สถานะ</th><th>จัดการ</th></tr>
            </thead>
            <tbody>
              {users.map((u, i) => (
                <tr key={u.id}>
                  <td>{i + 1}</td>
                  {columns.map((c) => <td key={c.label}>{c.value(u)}</td>)}
                  <td>
                    <span className={`feedback-status ${u.is_active && !u.must_change_password ? "has-feedback" : ""}`}>
                      {!u.is_active ? "ระงับ" : u.must_change_password ? "ยังไม่ตั้งรหัสผ่าน" : "ใช้งานแล้ว"}
                    </span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="weekly-feedback-action" onClick={() => resetPassword(u)}>รีเซ็ตรหัสผ่าน</button>{" "}
                    <button type="button" className="weekly-feedback-action" onClick={() => toggleActive(u)}>{u.is_active ? "ระงับ" : "เปิดใช้"}</button>
                  </td>
                </tr>
              ))}
              {!users.length && <tr><td className="sheet-empty-cell" colSpan={columns.length + 3}>{loading ? "กำลังโหลด…" : "ไม่มีบัญชี"}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
