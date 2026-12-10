"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFor } from "@/components/session";
import { api, type User } from "@/lib/api";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<User>("/auth/me").then(setUser).catch(() => {}); }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("new_password") !== form.get("confirm")) {
      setError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/auth/change-password", {
        method: "POST",
        json: { current_password: form.get("current_password"), new_password: form.get("new_password") },
      });
      router.replace(homeFor({ role: user?.role ?? "student", must_change_password: false }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="wordmark">
        <Image className="brand-logo brand-logo-login" src="/ced-logo-mark.png" width={96} height={96} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" loading="eager" />
        <span className="brand-copy-web"><strong>Computer Education</strong><small>FTE · KMUTNB</small></span>
      </div>
      <Image className="login-watermark" src="/ced-logo-mark.png" width={820} height={820} alt="" aria-hidden="true" />
      <section className="login-card">
        <h1>ตั้งรหัสผ่านใหม่</h1>
        {user?.must_change_password && <div className="login-error" role="status">เข้าใช้ครั้งแรก กรุณาตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน</div>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <form method="post" onSubmit={onSubmit}>
          <label>รหัสผ่านปัจจุบัน<input name="current_password" type="password" autoComplete="current-password" required /></label>
          <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัว ห้ามใช้รหัสนักศึกษา)<input name="new_password" type="password" minLength={8} autoComplete="new-password" required /></label>
          <label>ยืนยันรหัสผ่านใหม่<input name="confirm" type="password" minLength={8} autoComplete="new-password" required /></label>
          <button type="submit" disabled={busy}>บันทึกรหัสผ่าน →</button>
        </form>
        {user && !user.must_change_password && (
          <div className="demo-accounts"><small><a href={homeFor(user)}>← กลับไปหน้าหลัก</a></small></div>
        )}
      </section>
    </main>
  );
}
