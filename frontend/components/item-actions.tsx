"use client";

import { useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Pencil, Trash2 } from "lucide-react";
import { Modal } from "@/components/modal";

/**
 * The bin on a card. It asks in a dialog in the middle of the screen; when `blocked` is set the thing cannot
 * go (e.g. a room with students, whose evaluations hang on it) and the dialog says why instead.
 */
export function DeleteButton({ what, note, blocked, run, onDone }: {
  /** e.g. "ห้อง TCT-1" */
  what: string;
  note: string;
  blocked?: string;
  run: () => Promise<unknown>;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => dialog.current?.close();

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await run();
      close();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ลบไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="card-tool is-delete" aria-label={`ลบ${what}`} title={`ลบ${what}`}
        onClick={() => { setError(""); dialog.current?.showModal(); }}>
        <Trash2 size={18} aria-hidden />
      </button>
      <dialog ref={dialog} className="room-delete-dialog" aria-label={`ลบ${what}`}
        onCancel={(e) => { if (busy) e.preventDefault(); }}
        onClick={(e) => { if (e.target === dialog.current && !busy) close(); }}>
        <div className="room-delete-body">
          <span className={blocked ? "room-delete-icon is-warn" : "room-delete-icon"} aria-hidden>
            {blocked ? <AlertTriangle size={26} /> : <Trash2 size={26} />}
          </span>
          <h2>{blocked ? `ลบ${what} ไม่ได้` : `ลบ${what}?`}</h2>
          <p>{blocked ?? note}</p>
          {error && <p className="room-delete-error" role="alert">{error}</p>}
          <div className="room-delete-actions">
            {blocked ? (
              <button type="button" className="secondary" onClick={close} autoFocus>ปิด</button>
            ) : (
              <>
                <button type="button" className="secondary" onClick={close} disabled={busy} autoFocus>ยกเลิก</button>
                <button type="button" className="danger" onClick={remove} disabled={busy}>{busy ? "กำลังลบ…" : "ลบ"}</button>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}

/** The pencil on a card: a form in a centred dialog. `save` gets the form and throws to show an error. */
export function EditButton({ what, save, onDone, children }: {
  what: string;
  save: (form: FormData) => Promise<unknown>;
  onDone: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await save(new FormData(e.currentTarget));
      setOpen(false);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="card-tool is-edit" aria-label={`แก้ไข${what}`} title={`แก้ไข${what}`}
        onClick={() => { setError(""); setOpen(true); }}>
        <Pencil size={17} aria-hidden />
      </button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title={`แก้ไข${what}`}>
        <form className="modal-form" onSubmit={submit}>
          {children}
          {error && <p className="form-message is-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setOpen(false)} disabled={busy}>ยกเลิก</button>
            <button type="submit" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
