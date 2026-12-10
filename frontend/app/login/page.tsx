"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFor } from "@/components/session";
import { api, type User } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // already signed in: go straight to the workspace
    fetch("/api/v1/auth/me").then((r) => (r.ok ? r.json() : null)).then((me) => me && router.replace(homeFor(me))).catch(() => {});
  }, [router]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const user = await api<User>("/auth/login", {
        method: "POST",
        json: { username: form.get("username"), password: form.get("password") },
      });
      router.replace(homeFor(user));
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
        <h1>เข้าสู่ระบบ</h1>
        {error && <div className="login-error" role="alert">{error}</div>}
        <form method="post" onSubmit={onSubmit}>
          <label>อีเมลมหาวิทยาลัย หรือรหัสนักศึกษา
            <input name="username" autoComplete="username" placeholder="s68xxxxxxxxxx@email.kmutnb.ac.th" required />
          </label>
          <label>รหัสผ่าน<input name="password" type="password" autoComplete="current-password" required /></label>
          <button type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ →"}</button>
        </form>
        <div className="demo-accounts">
          <strong>เข้าใช้ครั้งแรก</strong>
          <div><b>นักศึกษา</b><span>ใช้รหัสนักศึกษา 13 หลักเป็นรหัสผ่าน</span></div>
          <div><b>อาจารย์</b><span>ใช้รหัสผ่านที่ได้รับจากผู้ดูแลระบบ</span></div>
          <small>ระบบจะให้ตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน</small>
        </div>
      </section>
    </main>
  );
}
