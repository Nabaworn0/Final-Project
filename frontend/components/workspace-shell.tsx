"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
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

  const items = nav.filter((n) => !n.roles || n.roles.includes(user.role));
  const title = Object.entries(titles).find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "";
  const area = portal === "ADMIN" ? "ผู้ดูแลระบบ" : portal === "INSTRUCTOR" ? "อาจารย์" : "นักศึกษา";
  const roleText = user.role === "admin" ? "ผู้ดูแลระบบ" : user.role === "instructor" ? "อาจารย์ผู้ประเมิน" : "นักศึกษาฝึกสอน";

  return (
    <SessionContext.Provider value={user}>
      <main className={`system-shell ${portal !== "STUDENT" ? "instructor-shell" : ""} ${menuOpen ? "menu-open" : ""}`}>
        <aside className="system-sidebar">
          <Link className="wordmark system-brand" href={home}>
            <Image className="brand-logo brand-logo-sidebar" src="/ced-logo-mark.png" width={64} height={64} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" loading="eager" />
            <span className="brand-copy-web"><strong>CED Assessment</strong><small>FTE · KMUTNB</small></span>
          </Link>
          <p className="role-chip">สำหรับ{area}</p>
          <nav>
            {items.map((item, index) => {
              const number = <span>{String(index + 1).padStart(2, "0")}</span>;
              if (item.soon) {
                return <a key={item.label} className="nav-soon" aria-disabled="true" title="จะเปิดใช้ในส่วนถัดไป">{number}{item.label}<small>เร็ว ๆ นี้</small></a>;
              }
              return <Link key={item.href} href={item.href} className={pathname.startsWith(item.href) ? "active" : ""} onClick={() => setMenuOpen(false)}>{number}{item.label}</Link>;
            })}
          </nav>
          <div className="system-user">
            <span>{user.full_name.trim().charAt(0) || "?"}</span>
            <div><strong>{user.full_name}</strong><small>{roleText}</small></div>
          </div>
          <div className="system-user-links">
            <Link href="/change-password">เปลี่ยนรหัสผ่าน</Link>
            <button type="button" onClick={logout}>ออกจากระบบ</button>
          </div>
        </aside>
        <section className="system-main">
          <header className="system-topbar">
            <button className="system-menu" type="button" aria-expanded={menuOpen} aria-label="เปิดเมนู" onClick={() => setMenuOpen(!menuOpen)}>☰</button>
            <div><p>พื้นที่{area}</p><h1>{title}</h1></div>
            <Link className="topbar-password" href="/change-password">{homeLabel}</Link>
            <div className="logout-form"><button type="button" onClick={logout}>ออกจากระบบ</button></div>
          </header>
          <div className="system-content">{children}</div>
        </section>
        {menuOpen && <button className="system-scrim" aria-label="ปิดเมนู" onClick={() => setMenuOpen(false)} />}
      </main>
    </SessionContext.Provider>
  );
}
