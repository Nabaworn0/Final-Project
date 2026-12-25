"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { Modal } from "@/components/modal";

/**
 * The bin on a card. It asks first; when `blocked` is set the thing cannot go (e.g. a room with students,
 * whose evaluations hang on it) and the dialog says why instead.
 */
export function DeleteButton({ what, note, blocked, permanent = true, verb = "ลบ", run, onDone }: {
  /** e.g. "ห้อง TCT-1" */
  what: string;
  note?: string;
  blocked?: string;
  /** false when it can be brought back (an account that is only switched off) */
  permanent?: boolean;
  /** what the button does, when it is not a plain delete */
  verb?: string;
  run: () => Promise<unknown>;
  onDone: () => void;
}) {
  async function remove() {
    const ok = await askConfirm({
      title: blocked ? `${verb}${what} ไม่ได้` : `${verb}${what}?`,
      note: blocked ?? note, blocked: !!blocked, permanent, run, confirmLabel: verb, busyLabel: `กำลัง${verb}…`,
    });
    if (ok) onDone();
  }

  return (
    <button type="button" className="card-tool is-delete" aria-label={`${verb}${what}`} title={`${verb}${what}`} onClick={remove}>
      <Trash2 size={18} aria-hidden />
    </button>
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
