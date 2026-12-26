"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { TONES, type CommentPhrase, type RubricCriterion, type Tone } from "@/lib/api";

const linesOf = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** Comments to press for one point of the form: a press adds the phrase as a line of the comment, another takes it out.
 * First what this instructor types often (found by itself), then the form's own phrases and the ones the instructor added. */
export function QuickWords({ criterion, often, own, comment, onComment, onAdd, onRemove }: {
  criterion: RubricCriterion; often: string[]; own: CommentPhrase[]; comment: string; onComment: (text: string) => void;
  onAdd: (tone: Tone, text: string) => Promise<boolean>; onRemove: (phrase: CommentPhrase) => void;
}) {
  const [adding, setAdding] = useState<Tone | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const lines = linesOf(comment);
  const shared = TONES.flatMap((t) => criterion.phrases[t.tone]);

  const typed = often.filter((p) => !shared.includes(p) && !own.some((o) => o.text === p));

  const toggle = (phrase: string) => onComment(lines.includes(phrase)
    ? comment.split("\n").filter((l) => l.trim() !== phrase).join("\n").trim()
    : [comment.trimEnd(), phrase].filter(Boolean).join("\n"));

  async function add(tone: Tone) {
    const phrase = text.trim().replace(/\s+/g, " ");
    if (!phrase || saving) return;
    setSaving(true);
    const ok = shared.includes(phrase) || await onAdd(tone, phrase);
    setSaving(false);
    if (!ok) return;
    if (!lines.includes(phrase)) toggle(phrase);
    setText("");
    setAdding(null);
  }
  async function remove(phrase: CommentPhrase) {
    if (await askConfirm({ title: "ลบคำนี้ออกจากปุ่มของคุณ?", target: phrase.text, note: "ความคิดเห็นที่เขียนไว้แล้วไม่หาย", confirmLabel: "ลบ" })) onRemove(phrase);
  }

  return (
    <div className="quick-words">
      {typed.length > 0 && (
        <div className="quick-row is-often" role="group" aria-label={`คำที่คุณพิมพ์บ่อย ข้อ ${criterion.number}`}>
          <b>พิมพ์บ่อย</b>
          <div>{typed.map((p) => <button key={p} type="button" aria-pressed={lines.includes(p)} onClick={() => toggle(p)}>{p}</button>)}</div>
        </div>
      )}
      {TONES.map(({ tone, label }) => (
        <div key={tone} className={`quick-row is-${tone}`} role="group" aria-label={`${label} ข้อ ${criterion.number}`}>
          <b>{label}</b>
          <div>
            {criterion.phrases[tone].map((p) => (
              <button key={p} type="button" aria-pressed={lines.includes(p)} onClick={() => toggle(p)}>{p}</button>
            ))}
            {own.filter((p) => p.tone === tone && !shared.includes(p.text)).map((p) => (
              <span key={p.id} className="quick-own">
                <button type="button" aria-pressed={lines.includes(p.text)} onClick={() => toggle(p.text)}>{p.text}</button>
                <button type="button" aria-label={`ลบคำ ${p.text}`} title="ลบคำนี้" onClick={() => remove(p)}><X size={15} aria-hidden /></button>
              </span>
            ))}
            {adding === tone ? (
              <span className="quick-new">
                <input autoFocus value={text} maxLength={120} placeholder="พิมพ์คำใหม่" aria-label={`คำใหม่ ${label} ข้อ ${criterion.number}`}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") { e.preventDefault(); add(tone); }
                    if (e.key === "Escape") { setAdding(null); setText(""); }
                  }} />
                <button type="button" disabled={saving || !text.trim()} onClick={() => add(tone)}>เพิ่ม</button>
                <button type="button" aria-label="ยกเลิกการเพิ่มคำ" title="ยกเลิก" onClick={() => { setAdding(null); setText(""); }}><X size={16} aria-hidden /></button>
              </span>
            ) : (
              <button type="button" className="quick-add" aria-label={`เพิ่มคำ ${label} ข้อ ${criterion.number}`} title="เพิ่มคำของคุณเอง" onClick={() => { setAdding(tone); setText(""); }}><Plus size={16} aria-hidden /> เพิ่มคำ</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
