"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { BackBar } from "@/components/back-bar";
import { homeFor, SessionContext } from "@/components/session";
import { api, type Role, type User } from "@/lib/api";

export type NavItem = { href: string; label: string; soon?: boolean; roles?: Role[] };

/** Sidebar layout from the prototype; checks the session and the role before showing anything. */
export function WorkspaceShell({ portal, roles, nav, home, homeLabel, titles, children }: {
  portal: "ADMIN" | "INSTRUCTOR" | "STUDENT";
  roles: Role[];
  nav: NavItem[];
  home: string;
  homeLabel: string;
  titles: Record<string, string>;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api<User>("/auth/me").then((me) => {
      if (me.must_change_password || !roles.includes(me.role)) router.replace(homeFor(me));
      else { setUser(me); setLoadError(""); }
    }).catch((e) => setLoadError(e.message)); // a 401 already sent the browser to /login
  }, [router, roles, attempt]);

  // One browser keeps one login per address: signing in to another account in a second tab
  // replaces this tab's account too. Check again whenever the tab comes back into view, so a
  // stale page explains the switch instead of failing with "ไม่มีสิทธิ์ใช้งานส่วนนี้".
  const [switchedTo, setSwitchedTo] = useState<User | null>(null);
  useEffect(() => {
    if (!user) return;
    function recheck() {
      if (document.visibilityState !== "visible") return;
      api<User>("/auth/me").then((me) => { if (me.id !== user?.id) setSwitchedTo(me); }).catch(() => {});
    }
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [user]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  if (!user) {
    return (
      <div className="loading-screen" role={loadError ? "alert" : "status"}>
        {loadError
          ? <>ติดต่อเซิร์ฟเวอร์ไม่ได้ ({loadError}) <button type="button" className="danger-link" onClick={() => setAttempt((n) => n + 1)}>ลองใหม่</button></>
          : "กำลังโหลด…"}
      </div>
    );
  }

  if (switchedTo) {
    const name = switchedTo.role === "admin" ? "ผู้ดูแลระบบ" : switchedTo.role === "instructor" ? "อาจารย์" : "นักศึกษา";
    return (
      <div className="loading-screen" role="alert">
        <p>
          เบราว์เซอร์นี้เข้าสู่ระบบเป็น <strong>{switchedTo.full_name}</strong> ({name}) จากอีกแท็บแล้ว
          หน้านี้ของ {user.full_name} จึงใช้งานต่อไม่ได้
        </p>
        <p>
          <button type="button" className="danger-link" onClick={() => { window.location.href = homeFor(switchedTo); }}>
            ไปหน้าของ{name}
          </button>
          {" · "}
          <button type="button" className="danger-link" onClick={logout}>เข้าสู่ระบบใหม่</button>
        </p>
        <small>ถ้าต้องการเปิดหลายบัญชีพร้อมกัน ให้ใช้คนละที่อยู่ เช่น localhost, 127.0.0.1 และ 127.0.0.2</small>
      </div>
    );
  }

  const items = nav.filter((n) => !n.roles || n.roles.includes(user.role));
  const title = Object.entries(titles).find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "";
  const area = portal === "ADMIN" ? "ผู้ดูแลระบบ" : portal === "INSTRUCTOR" ? "อาจารย์" : "นักศึกษา";
  // the name of a page in this area, for the back button ("ย้อนกลับ · รายวิชาและรายชื่อ")
  const titleFor = (url: string) => {
    const path = url.split("?")[0];
    const named = [...Object.entries(titles), ...nav.map((n) => [n.href, n.label] as [string, string])]
      .filter(([prefix]) => path.startsWith(prefix)).sort((a, b) => b[0].length - a[0].length);
    return named[0]?.[1] ?? null;
  };
  // top-right account label: only the role for local accounts; the person's name with the role
  // in brackets under it once they sign in through KMUTNB SSO
  const roleText = user.role === "admin" ? "Admin" : user.role === "instructor" ? "บุคลากร" : "นักศึกษา";
  const shownName = user.sso ? user.full_name : roleText;

  return (
    <SessionContext.Provider value={user}>
      <main className={`system-shell top-shell ${portal !== "STUDENT" ? "instructor-shell" : ""} ${menuOpen ? "menu-open" : ""}`}>
        {/* menu across the top: account row, then the section tabs (a drop-down list on phones) */}
        <header className="top-nav">
          <div className="top-nav-row">
            <Link className="wordmark top-brand" href={home} onClick={() => setMenuOpen(false)}>
              <Image className="brand-logo top-brand-logo" src="/ced-logo-mark.png" width={40} height={40} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" loading="eager" />
              <span><strong>CED Assessment</strong><small>FTE · KMUTNB</small></span>
            </Link>
            <div className="top-account">
              <span className="top-avatar" aria-hidden="true">{shownName.trim().charAt(0).toUpperCase() || "?"}</span>
              <div className="top-user"><strong>{shownName}</strong>{user.sso && <small>({roleText})</small>}</div>
              <Link className="top-password" href="/change-password">{homeLabel.replace(" ↗", "")}</Link>
              <button type="button" className="top-logout" onClick={logout}>ออกจากระบบ</button>
              <button className="top-menu-button" type="button" aria-expanded={menuOpen} aria-controls="top-tabs" aria-label="เปิดเมนู" onClick={() => setMenuOpen(!menuOpen)}>☰</button>
            </div>
          </div>
          <nav id="top-tabs" className="top-tabs" aria-label={`เมนู${area}`}>
            {items.map((item) => {
              if (item.soon) {
                return <a key={item.label} className="nav-soon" aria-disabled="true" title="จะเปิดใช้ในส่วนถัดไป">{item.label}<small>เร็ว ๆ นี้</small></a>;
              }
              const active = pathname.startsWith(item.href);
              return <Link key={item.href} href={item.href} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>{item.label}</Link>;
            })}
            <div className="top-tabs-account">
              <Link href="/change-password" onClick={() => setMenuOpen(false)}>เปลี่ยนรหัสผ่าน</Link>
              <button type="button" onClick={logout}>ออกจากระบบ</button>
            </div>
          </nav>
        </header>
        <section className="system-main">
          <header className="system-topbar top-page-title">
            <div><p>พื้นที่{area}</p><h1>{title}</h1></div>
          </header>
          <div className="system-content">
            <Suspense><BackBar roots={items.map((i) => i.href)} titleFor={titleFor} /></Suspense>
            {children}
          </div>
        </section>
        {menuOpen && <button className="system-scrim" aria-label="ปิดเมนู" onClick={() => setMenuOpen(false)} />}
      </main>
    </SessionContext.Provider>
  );
}
