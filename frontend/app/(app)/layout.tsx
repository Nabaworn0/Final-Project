"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SessionContext } from "@/components/session";
import { api, roleLabel, type User } from "@/lib/api";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/dashboard", label: "หน้าหลัก", roles: ["student", "instructor", "admin"] },
  { href: "/courses", label: "รายวิชา", roles: ["student", "instructor", "admin"] },
  { href: "/admin/instructors", label: "บัญชีอาจารย์", roles: ["admin"] },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    api<User>("/auth/me").then((me) => {
      if (me.must_change_password) router.replace("/change-password");
      else setUser(me);
    }).catch(() => {});
  }, [router]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  if (!user) {
    return <div className="flex flex-1 items-center justify-center text-muted-foreground">กำลังโหลด…</div>;
  }

  return (
    <SessionContext.Provider value={user}>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
            <Image src="/ced-logo-mark.png" width={32} height={32} alt="" />
            CED Teaching Assessment
          </Link>
          <nav className="flex gap-1">
            {nav.filter((n) => n.roles.includes(user.role)).map((n) => (
              <Link key={n.href} href={n.href} className={cn(
                "rounded-md px-3 py-1.5 text-sm hover:bg-muted",
                pathname.startsWith(n.href) && "bg-accent font-medium",
              )}>{n.label}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span>{user.full_name} <span className="text-muted-foreground">({roleLabel[user.role]})</span></span>
            <Link href="/change-password" className="text-muted-foreground hover:underline">เปลี่ยนรหัสผ่าน</Link>
            <Button variant="outline" size="sm" onClick={logout}>ออกจากระบบ</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </SessionContext.Provider>
  );
}
