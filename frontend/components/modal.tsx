"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** A dialog in the middle of the screen over a dimmed page; Esc or a click outside closes it. */
export function Modal({ open, onClose, title, wide, children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} className={`app-modal${wide ? " is-wide" : ""}`} aria-label={title}
      onClose={(e) => { if (e.target === ref.current) onClose(); /* not a dialog opened from inside this one */ }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="app-modal-body">
          <div className="app-modal-head">
            <h2>{title}</h2>
            <button type="button" className="app-modal-close" aria-label="ปิด" onClick={onClose}><X size={20} aria-hidden /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
