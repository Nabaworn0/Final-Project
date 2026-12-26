"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BookOpenCheck, ChevronDown, KeyRound, LogOut, UserRound } from "lucide-react";

/** The signed-in account at the top right; opens to read the guide, change the password or sign out. */
export function AccountMenu({ name, role, onGuide, onLogout }: { name: string; role?: string; onGuide: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="account" ref={box}>
      <button ref={trigger} type="button" className="top-account" aria-expanded={open} aria-controls="account-menu" aria-label={`บัญชี ${name}`} onClick={() => setOpen(!open)}>
        <span className="top-avatar" aria-hidden="true"><UserRound size={20} /></span>
        <span className="top-user"><strong>{name}</strong>{role && <small>({role})</small>}</span>
        <ChevronDown className="account-arrow" size={18} aria-hidden="true" />
      </button>
      {open && (
        <div id="account-menu" className="account-menu">
          <button type="button" onClick={() => { setOpen(false); onGuide(); }}><BookOpenCheck size={18} aria-hidden="true" /> คู่มือการใช้งาน</button>
          <Link href="/change-password"><KeyRound size={18} aria-hidden="true" /> เปลี่ยนรหัสผ่าน</Link>
          <button type="button" className="is-logout" onClick={onLogout}><LogOut size={18} aria-hidden="true" /> ออกจากระบบ</button>
        </div>
      )}
    </div>
  );
}
