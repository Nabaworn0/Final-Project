"use client";

import { ArrowLeft, ArrowRight, FlaskConical, GraduationCap, Lock, Presentation, ShieldCheck, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFor } from "@/components/session";
import { api, ApiError, type Role, type User } from "@/lib/api";

// Testing several roles on one computer: a browser keeps one login per address, so each role
// signs in on its own address (see README). Only on these addresses, and only while the API
// runs in dev mode (it answers 404 to the handoff calls on a server).
const ROLE_HOST: Record<Role, string> = { admin: "localhost", instructor: "127.0.0.2", student: "127.0.0.1" };

// /login?sso_error=<code>, set by the API's KMUTNB SSO callback
const SSO_ERRORS: Record<string, string> = {
  no_account: "ยังไม่มีบัญชีของท่านในระบบ กรุณาติดต่ออาจารย์ประจำวิชาหรือผู้ดูแลระบบ",
  denied: "ท่านยังไม่ได้อนุญาตให้ระบบเข้าถึงข้อมูลจาก KMUTNB SSO",
  state: "การเข้าสู่ระบบหมดเวลาหรือไม่ถูกต้อง กรุณาลองอีกครั้ง",
  sso: "เชื่อมต่อ KMUTNB SSO ไม่สำเร็จ กรุณาลองอีกครั้ง หรือเข้าสู่ระบบด้วยรหัสผ่าน",
};

type View = "home" | "demo" | "admin";

// one-click test accounts (the API's /auth/demo, on only while DEMO_LOGIN=true)
const DEMO_ACCOUNTS: { role: "student" | "instructor"; title: string; detail: string; icon: LucideIcon }[] = [
  { role: "student", title: "นักศึกษา", detail: "บัญชีทดลอง · ดูแผนการสอน ซ้อมสอน และผลประเมิน", icon: GraduationCap },
  { role: "instructor", title: "อาจารย์", detail: "บัญชีทดลอง · ดูรายวิชา ให้ Feedback และประเมิน", icon: Presentation },
];

export default function LoginPage() {
  const router = useRouter();
  const [view, setView] = useState<View>("home");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("sso_error");
    const status = (path: string) => fetch(path).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([status("/api/v1/auth/sso/status"), status("/api/v1/auth/demo/status")]).then(([sso, demo]) => {
      setSsoEnabled(Boolean(sso?.enabled));
      setDemoEnabled(Boolean(demo?.enabled));
      if (code) setError(SSO_ERRORS[code] ?? SSO_ERRORS.sso);
    });
  }, []);

  useEffect(() => {
    // already signed in: go straight to the workspace
    fetch("/api/v1/auth/me").then((r) => (r.ok ? r.json() : null)).then((me) => me && router.replace(homeFor(me))).catch(() => {});
  }, [router]);

  function open(next: View) {
    setError("");
    setView(next);
  }

  /** Sign in on the role's own address. False when this isn't a test address or the API is not in dev mode. */
  async function signInOnRoleAddress(path: string, json: object): Promise<boolean> {
    if (!Object.values(ROLE_HOST).includes(window.location.hostname)) return false;
    const handoff = await api<{ user: User; token: string }>(path, { method: "POST", json })
      .catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
    if (!handoff) return false;
    const host = ROLE_HOST[handoff.user.role];
    if (host !== window.location.hostname) {
      // the token goes in the #fragment, so it never reaches a server log
      const port = window.location.port ? `:${window.location.port}` : "";
      window.location.assign(`${window.location.protocol}//${host}${port}/login/handoff#${handoff.token}`);
      return true;
    }
    await api("/auth/dev-handoff/redeem", { method: "POST", json: { token: handoff.token } });
    router.replace(homeFor(handoff.user));
    return true;
  }

  async function demoLogin(role: "student" | "instructor") {
    setBusy(true);
    setError("");
    try {
      if (await signInOnRoleAddress("/auth/demo/handoff", { role })) return;
      const user = await api<User>("/auth/demo/login", { method: "POST", json: { role } });
      router.replace(homeFor(user));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const credentials = { username: form.get("username"), password: form.get("password") };
      if (await signInOnRoleAddress("/auth/dev-handoff", credentials)) return;
      const user = await api<User>("/auth/login", { method: "POST", json: credentials });
      router.replace(homeFor(user));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const back = (
    <button type="button" className="login-back" onClick={() => open("home")}><ArrowLeft size={16} /> ย้อนกลับ</button>
  );

  return (
    <main className="login-page">
      <div className="wordmark">
        <Image className="brand-logo brand-logo-login" src="/ced-logo-mark.png" width={96} height={96} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" loading="eager" />
        <span className="brand-copy-web"><strong>Computer Education</strong><small>FTE · KMUTNB</small></span>
      </div>
      <Image className="login-watermark" src="/ced-logo-mark.png" width={820} height={820} alt="" aria-hidden="true" />
      <section className="login-card">
        {view === "home" && (
          <>
            <h1>เข้าสู่ระบบ</h1>
            {error && <div className="login-error" role="alert">{error}</div>}
            <div className="login-choices">
              {ssoEnabled && (
                <a className="login-choice login-choice-sso" href="/api/v1/auth/sso/login">
                  <span className="login-choice-icon" aria-hidden="true"><ShieldCheck size={22} /></span>
                  <span><b>เข้าสู่ระบบด้วย KMUTNB SSO</b><small>นักศึกษาและบุคลากร มจพ.</small></span>
                  <ArrowRight className="login-choice-arrow" size={20} aria-hidden="true" />
                </a>
              )}
              {demoEnabled && (
                <button type="button" className="login-choice login-choice-demo" onClick={() => open("demo")}>
                  <span className="login-choice-icon" aria-hidden="true"><FlaskConical size={22} /></span>
                  <span><b>เข้าระบบทดลอง</b><small>บัญชีนักศึกษาและอาจารย์สำหรับทดสอบ</small></span>
                  <ArrowRight className="login-choice-arrow" size={20} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="login-choice login-choice-admin" onClick={() => open("admin")}>
                <span className="login-choice-icon" aria-hidden="true"><Lock size={21} /></span>
                <span><b>ผู้ดูแลระบบ</b><small>เข้าด้วยอีเมลและรหัสผ่าน</small></span>
                <ArrowRight className="login-choice-arrow" size={20} aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {view === "demo" && (
          <>
            {back}
            <h1 className="login-subtitle">เข้าระบบทดลอง</h1>
            <p className="login-lead">เลือกบัญชีที่ต้องการ กดแล้วเข้าใช้งานได้ทันที</p>
            {error && <div className="login-error" role="alert">{error}</div>}
            <div className="demo-tiles">
              {DEMO_ACCOUNTS.map((a) => (
                <button key={a.role} type="button" className={`demo-tile demo-tile-${a.role}`} disabled={busy} onClick={() => demoLogin(a.role)}>
                  <span className="demo-tile-icon" aria-hidden="true"><a.icon size={24} /></span>
                  <b>{a.title}</b>
                  <small>{a.detail}</small>
                  <span className="demo-tile-go">{busy ? "กำลังเข้า…" : <>เข้าใช้งาน <ArrowRight size={15} /></>}</span>
                </button>
              ))}
            </div>
            <p className="login-note">ข้อมูลในบัญชีทดลองใช้สำหรับทดสอบระบบเท่านั้น</p>
          </>
        )}

        {view === "admin" && (
          <>
            {back}
            <h1 className="login-subtitle">ผู้ดูแลระบบ</h1>
            <p className="login-lead">จัดการรายวิชา บัญชีผู้ใช้ และแบบประเมิน</p>
            {error && <div className="login-error" role="alert">{error}</div>}
            <form method="post" onSubmit={onSubmit}>
              <label>อีเมล
                <input name="username" autoComplete="username" placeholder="admin@email.kmutnb.ac.th" required autoFocus />
              </label>
              <label>รหัสผ่าน<input name="password" type="password" autoComplete="current-password" required /></label>
              <button type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ →"}</button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
