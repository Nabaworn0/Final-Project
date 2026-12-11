"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const TRAIL_KEY = "ced-trail";
// query keys that only pick what to show on a menu page (course, exam kind, a fresh-upload note):
// changing them is not "going into" something, so they never need a way back
const PICKER_KEYS = new Set(["course", "kind", "new", "plan"]);

function readTrail(): string[] {
  try { return JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? "[]"); } catch { return []; }
}

/** The page one level up when there is no earlier page in this tab (a link opened directly). */
function parentOf(pathname: string, search: URLSearchParams, roots: string[]): string | null {
  const drill = [...search.keys()].filter((k) => !PICKER_KEYS.has(k));
  if (drill.length) {
    const up = new URLSearchParams(search);
    up.delete(drill[drill.length - 1]);
    const q = up.toString();
    return q ? `${pathname}?${q}` : pathname;
  }
  if (roots.includes(pathname)) return null;
  const parent = pathname.split("/").slice(0, -1).join("/");
  return parent.split("/").length > 2 ? parent : null;
}

/** "← ย้อนกลับ" above every page: back to the page this tab came from, else one level up. */
export function BackBar({ roots, titleFor }: { roots: string[]; titleFor: (url: string) => string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const url = search.toString() ? `${pathname}?${search}` : pathname;
  const [previous, setPrevious] = useState<string | null>(null);

  // remember the pages visited in this tab; coming back to one drops what was opened after it
  useEffect(() => {
    const trail = readTrail();
    const seen = trail.lastIndexOf(url);
    const next = seen >= 0 ? trail.slice(0, seen + 1) : [...trail, url].slice(-30);
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(next));
    const timer = setTimeout(() => setPrevious(next.length > 1 ? next[next.length - 2] : null));
    return () => clearTimeout(timer);
  }, [url]);

  const parent = parentOf(pathname, search, roots);
  const target = previous ?? parent;
  if (!target) return null;
  const label = titleFor(target);

  return (
    <nav className="page-back" aria-label="ย้อนกลับ">
      <button type="button" onClick={() => (previous ? router.back() : router.push(target))}>
        <span aria-hidden="true">←</span> ย้อนกลับ{label ? <small>{label}</small> : null}
      </button>
    </nav>
  );
}
