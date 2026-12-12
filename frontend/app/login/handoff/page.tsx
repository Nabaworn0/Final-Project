"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFor } from "@/components/session";
import { api, type User } from "@/lib/api";

/**
 * The role's own test address receives the login from the address it was typed on (dev mode):
 * the one-use token in the #fragment becomes this address's session, then on to the workspace.
 */
export default function LoginHandoffPage() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    const token = window.location.hash.slice(1);
    history.replaceState(null, "", window.location.pathname); // drop the token from the address bar
    if (!token) { router.replace("/login"); return; }
    api<User>("/auth/dev-handoff/redeem", { method: "POST", json: { token } })
      .then((user) => router.replace(homeFor(user)))
      .catch((e) => setError((e as Error).message));
  }, [router]);

  return (
    <main className="loading-screen" role={error ? "alert" : "status"}>
      {error ? <p>{error} <Link href="/login">เข้าสู่ระบบ</Link></p> : <p>กำลังเข้าสู่ระบบ…</p>}
    </main>
  );
}
