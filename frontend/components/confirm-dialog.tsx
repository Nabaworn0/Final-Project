"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CircleHelp, Trash2, type LucideIcon } from "lucide-react";

type Ask = {
  /** the question, e.g. "ลบแผนการสอนนี้?" */
  title: string;
  /** the name of the thing it is about, shown in its own box so the wrong one is easy to spot */
  target?: string;
  note?: ReactNode;
  /** shows the "ลบแล้วกู้คืนไม่ได้" strip */
  permanent?: boolean;
  /** danger: something is deleted or lost · warn: can be undone, but affects someone · primary: go ahead */
  tone?: "danger" | "warn" | "primary";
  icon?: LucideIcon;
  confirmLabel?: string;
  cancelLabel?: string;
  /** nothing to confirm: only says why it can't be done */
  blocked?: boolean;
  /** runs while the dialog stays open; when it throws, the dialog shows the error and can be tried again */
  run?: () => Promise<unknown>;
  busyLabel?: string;
};
type Request = Ask & { resolve: (ok: boolean) => void };

let show: ((request: Request) => void) | null = null;

/** Ask before doing something, in the middle of the screen: `if (!(await askConfirm({ title }))) return;` */
export function askConfirm(ask: Ask): Promise<boolean> {
  return new Promise((resolve) => (show ? show({ ...ask, resolve }) : resolve(false)));
}

/** The one confirm dialog of the site, placed in the root layout. */
export function ConfirmHost() {
  const ref = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    show = (next) => {
      setError("");
      setRequest((current) => { current?.resolve(false); return next; });
    };
    return () => { show = null; };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (request && !d?.open) d?.showModal();
    if (!request && d?.open) d.close();
  }, [request]);

  // the browser's back button leaves the page the question was about
  useEffect(() => {
    if (!request) return;
    const leave = () => { request.resolve(false); setRequest(null); };
    window.addEventListener("popstate", leave);
    return () => window.removeEventListener("popstate", leave);
  }, [request]);

  function finish(ok: boolean) {
    request?.resolve(ok);
    setRequest(null);
  }

  async function confirm() {
    if (!request?.run) return finish(true);
    setBusy(true);
    setError("");
    try {
      await request.run();
      finish(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  const tone = request?.blocked ? "warn" : request?.tone ?? "danger";
  const Icon = request?.icon ?? (tone === "danger" ? Trash2 : tone === "warn" ? AlertTriangle : CircleHelp);

  return (
    <dialog ref={ref} className={`confirm-dialog is-${tone}`} role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-text"
      onCancel={(e) => { if (busy) e.preventDefault(); }}
      onClose={() => {
        if (ref.current?.open) return; // another question is already showing
        if (busy) ref.current?.showModal(); // a second Esc closes it whatever onCancel says
        else finish(false);
      }}
      onClick={(e) => { if (e.target === ref.current && !busy) finish(false); }}>
      {request && (
        <div className="confirm-body">
          <span className="confirm-icon" aria-hidden><Icon size={28} /></span>
          <h2 id="confirm-title">{request.title}</h2>
          <div id="confirm-text" className="confirm-text">
            {request.target && <strong className="confirm-target">{request.target}</strong>}
            {request.note && <p>{request.note}</p>}
            {request.permanent && !request.blocked && <p className="confirm-permanent"><AlertTriangle size={16} aria-hidden /> ลบแล้วกู้คืนไม่ได้</p>}
          </div>
          {error && <p className="confirm-error" role="alert">{error}</p>}
          <div className="confirm-actions">
            <button type="button" className="is-cancel" onClick={() => finish(false)} disabled={busy} autoFocus>
              {request.blocked ? "เข้าใจแล้ว" : request.cancelLabel ?? "ยกเลิก"}
            </button>
            {!request.blocked && (
              <button type="button" className="is-confirm" onClick={confirm} disabled={busy}>
                {busy ? request.busyLabel ?? "กำลังทำรายการ…" : request.confirmLabel ?? "ยืนยัน"}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
