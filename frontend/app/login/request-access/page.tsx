"use client";

import { ArrowLeft, Clock, ShieldCheck, ShieldX, UserCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

// Staff who signed in through KMUTNB SSO without an account here land on this page (the API's
// SSO callback sends them). Who they are comes from a short httpOnly cookie the callback set.
type AccessRequest = { full_name: string; email: string; username: string | null; status: "new" | "pending" | "rejected" | "approved" };

const STATUS: Record<AccessRequest["status"], { title: string; text: string }> = {
  new: { title: "ขอสิทธิ์อาจารย์", text: "บัญชี KMUTNB SSO ของท่านยังไม่มีสิทธิ์ในระบบนี้ ส่งคำขอให้ผู้ดูแลระบบอนุมัติก่อนเข้าใช้งาน" },
  pending: { title: "ส่งคำขอแล้ว", text: "ผู้ดูแลระบบได้รับคำขอของท่านแล้ว เมื่ออนุมัติแล้วให้กลับมาเข้าสู่ระบบด้วย KMUTNB SSO อีกครั้ง" },
  rejected: { title: "คำขอไม่ได้รับอนุมัติ", text: "ผู้ดูแลระบบยังไม่อนุมัติคำขอของท่าน หากต้องการใช้งาน ส่งคำขออีกครั้งหรือติดต่อผู้ดูแลระบบ" },
  approved: { title: "อนุมัติแล้ว", text: "บัญชีของท่านใช้งานได้แล้ว เข้าสู่ระบบด้วย KMUTNB SSO ได้เลย" },
};

export default function RequestAccessPage() {
  const [request, setRequest] = useState<AccessRequest | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/v1/auth/sso/access-request")
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => null))?.detail ?? "โหลดข้อมูลไม่สำเร็จ"))))
      .then(setRequest)
      .catch((e: Error) => setError(e.message));
  }, []);

  async function send() {
    setBusy(true);
    setError("");
    const r = await fetch("/api/v1/auth/sso/access-request", { method: "POST" }).catch(() => null);
    if (r?.ok) setRequest(await r.json());
    else setError((await r?.json().catch(() => null))?.detail ?? "ส่งคำขอไม่สำเร็จ กรุณาลองอีกครั้ง");
    setBusy(false);
  }

  const status = request ? STATUS[request.status] : null;
  const Icon = request?.status === "pending" ? Clock : request?.status === "rejected" ? ShieldX
    : request?.status === "approved" ? UserCheck : ShieldCheck;

  return (
    <main className="login-page">
      <div className="wordmark">
        <Image className="brand-logo brand-logo-login" src="/ced-logo-mark.png" width={96} height={96} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" loading="eager" />
        <span className="brand-copy-web"><strong>Computer Education</strong><small>FTE · KMUTNB</small></span>
      </div>
      <Image className="login-watermark" src="/ced-logo-mark.png" width={820} height={820} alt="" aria-hidden="true" />
      <section className="login-card">
        <Link className="login-back" href="/login"><ArrowLeft size={16} /> กลับไปหน้าเข้าสู่ระบบ</Link>
        {!request && !error && <p className="login-lead">กำลังโหลด…</p>}
        {!request && error && (
          <>
            <h1 className="login-subtitle">ขอสิทธิ์อาจารย์</h1>
            <div className="login-error" role="alert">{error}</div>
            <a className="login-choice login-choice-sso access-action" href="/api/v1/auth/sso/login">
              <span><b>เข้าสู่ระบบด้วย KMUTNB SSO</b></span>
            </a>
          </>
        )}
        {request && status && (
          <>
            <span className={`access-icon access-${request.status}`} aria-hidden="true"><Icon size={28} /></span>
            <h1 className="login-subtitle">{status.title}</h1>
            <p className="login-lead">{status.text}</p>
            <dl className="access-who">
              <div><dt>ชื่อ</dt><dd>{request.full_name}</dd></div>
              <div><dt>บัญชี SSO</dt><dd>{request.username}</dd></div>
              <div><dt>อีเมล</dt><dd>{request.email}</dd></div>
              <div><dt>สิทธิ์ที่ขอ</dt><dd>อาจารย์</dd></div>
            </dl>
            {error && <div className="login-error" role="alert">{error}</div>}
            {(request.status === "new" || request.status === "rejected") && (
              <button type="button" className="login-choice login-choice-demo access-action" disabled={busy} onClick={send}>
                <span><b>{busy ? "กำลังส่งคำขอ…" : request.status === "new" ? "ส่งคำขอสิทธิ์อาจารย์" : "ส่งคำขออีกครั้ง"}</b></span>
              </button>
            )}
            {request.status === "approved" && (
              <a className="login-choice login-choice-sso access-action" href="/api/v1/auth/sso/login">
                <span><b>เข้าสู่ระบบด้วย KMUTNB SSO</b></span>
              </a>
            )}
          </>
        )}
      </section>
    </main>
  );
}
