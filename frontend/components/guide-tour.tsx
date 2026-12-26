"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpenCheck, MousePointerClick, X, type LucideIcon } from "lucide-react";
import type { GuideStep } from "@/lib/guide";
import { findTarget } from "@/lib/page-guide";

/** The step-by-step guide: dims the page, lights up one menu, or one part of the page, at a time and explains it.
 *  On phones the left menu is folded away, so the menu button is lit up instead. */
export function GuideTour({ steps, icons, onClose }: {
  steps: GuideStep[];
  icons: Record<string, LucideIcon>;
  onClose: () => void;
}) {
  const [at, setAt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const step = steps[at];
  const isLast = at === steps.length - 1;
  const Icon = (step.href && icons[step.href]) || (step.target ? MousePointerClick : BookOpenCheck);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    next.current?.focus();
    const from = window.scrollY;
    return () => window.scrollTo({ top: from, behavior: "instant" }); // back to where the reader was
  }, []);

  // Bring the part into view, light it up and put the card next to it; again when the window changes.
  useLayoutEffect(() => {
    const phone = window.matchMedia("(max-width:900px)").matches;
    const find = () => step.target ? findTarget(step.target)
      : step.href ? document.querySelector<HTMLElement>(phone ? ".side-menu-button" : `.side-links a[href="${step.href}"]`)
      : isLast ? document.querySelector<HTMLElement>(".top-account") : null;
    function place() {
      const s = spot.current, c = card.current;
      if (!s || !c) return;
      const target = find();
      s.dataset.on = target ? "yes" : "no";
      c.style.left = c.style.top = "";
      if (!target) return;
      const r = target.getBoundingClientRect();
      const room = 16, gap = 20, w = c.offsetWidth, h = c.offsetHeight;
      // a tall part is lit only as far down as leaves room for the card under it
      const fits = window.innerHeight - r.top - h - gap - room;
      const above = r.top - h - gap >= room;
      const height = step.target && !above ? Math.min(r.height, Math.max(fits, 60)) : r.height;
      Object.assign(s.style, { left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${height + 10}px` });
      if (phone && !step.target) return; // the card stays in the middle
      const beside = !!step.href;
      const left = beside ? r.right + 24 : step.target ? r.left : r.right - w;
      const top = beside ? r.top + r.height / 2 - h / 2 : height <= fits ? r.top + height + gap : r.top - h - gap;
      c.style.left = `${Math.max(room, Math.min(left, window.innerWidth - w - room))}px`;
      c.style.top = `${Math.max(room, Math.min(top, window.innerHeight - h - room))}px`;
    }
    const target = find();
    if (step.target && target) {
      const clear = Math.max(100, parseFloat(getComputedStyle(target).scrollMarginTop) || 0); // below the bars stuck to the top
      window.scrollBy({ top: target.getBoundingClientRect().top - clear, behavior: "instant" });
    }
    else target?.scrollIntoView({ block: "nearest" });
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [step, isLast]);

  function go(n: number) {
    if (n >= steps.length) return onClose();
    setAt(Math.max(0, n));
    next.current?.focus(); // "ย้อนกลับ" disappears on the first step; keep the keyboard inside
  }

  return (
    <dialog ref={dialog} className="guide" aria-label="คู่มือการใช้งาน" onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && !isLast) go(at + 1);
        if (e.key === "ArrowLeft") go(at - 1);
      }}>
      <div ref={spot} className="guide-spot" data-on="no" aria-hidden="true" />
      <div ref={card} className="guide-card">
        <button type="button" className="guide-close" aria-label="ปิดคู่มือ" onClick={onClose}><X size={20} aria-hidden="true" /></button>
        <div aria-live="polite">
          <div className="guide-head">
            <span className="guide-icon" aria-hidden="true"><Icon size={26} /></span>
            <div><small>{at + 1} จาก {steps.length}</small><h2>{step.title}</h2></div>
          </div>
          <p>{step.text}</p>
          {step.points.length > 0 && <ul>{step.points.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
        <div className="guide-bar" aria-hidden="true"><i style={{ width: `${((at + 1) / steps.length) * 100}%` }} /></div>
        <div className="guide-actions">
          {!isLast && <button type="button" className="guide-skip" onClick={onClose}>ข้าม</button>}
          {at > 0 && <button type="button" className="guide-back" onClick={() => go(at - 1)}>ย้อนกลับ</button>}
          <button ref={next} type="button" className="guide-next" onClick={() => go(at + 1)}>{!isLast ? "ถัดไป" : step.target ? "เข้าใจแล้ว" : "เริ่มใช้งาน"}</button>
        </div>
      </div>
    </dialog>
  );
}
