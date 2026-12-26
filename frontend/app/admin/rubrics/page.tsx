"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, score, thaiDate, TONES, type Phrases, type Rubric, type RubricCriterion, type RubricDraft, type RubricSummary } from "@/lib/api";

const toDraft = (r: Rubric): RubricDraft => ({
  name: r.name,
  criteria: r.criteria.map((c) => ({
    section: c.section, form: c.form, title: c.title,
    items: c.items.map((i) => ({ title: i.title, max_score: i.max_score })),
    phrases: c.phrases,
  })),
});

export default function RubricsPage() {
  const [list, setList] = useState<RubricSummary[] | null>(null);
  const [shown, setShown] = useState<Rubric | null>(null);
  const [draft, setDraft] = useState<RubricDraft | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const rows = await api<RubricSummary[]>("/rubrics");
    setList(rows);
    return rows;
  }, []);
  const open = useCallback(async (id: string) => {
    setDraft(null);
    setShown(await api<Rubric>(`/rubrics/${id}`));
  }, []);

  useEffect(() => {
    api<RubricSummary[]>("/rubrics")
      .then(async (rows) => {
        setList(rows);
        const first = rows.find((r) => r.is_active) ?? rows[0];
        if (first) setShown(await api<Rubric>(`/rubrics/${first.id}`));
      })
      .catch((e) => setMessage({ text: e.message, error: true }));
  }, []);

  async function act(run: () => Promise<unknown>, text: string) {
    setPending(true);
    setMessage(null);
    try {
      await run();
      setMessage({ text });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setPending(false);
    }
  }

  const activate = async (r: RubricSummary) => {
    if (!(await askConfirm({
      title: `เปิดใช้แบบประเมินรุ่นที่ ${r.version}?`, tone: "primary", icon: ClipboardCheck, confirmLabel: "เปิดใช้",
      note: "การประเมินที่เริ่มหลังจากนี้จะใช้รุ่นนี้ ส่วนที่เริ่มไปแล้วยังใช้รุ่นเดิม",
    }))) return;
    act(async () => { await api(`/rubrics/${r.id}/activate`, { method: "POST" }); await load(); await open(r.id); }, `เปิดใช้รุ่นที่ ${r.version} แล้ว`);
  };
  const remove = async (r: RubricSummary) => {
    if (!(await askConfirm({ title: `ลบแบบประเมินรุ่นที่ ${r.version}?`, permanent: true, confirmLabel: "ลบ" }))) return;
    act(async () => {
      await api(`/rubrics/${r.id}`, { method: "DELETE" });
      const rows = await load();
      const a = rows.find((x) => x.is_active);
      if (a) await open(a.id);
    }, `ลบรุ่นที่ ${r.version} แล้ว`);
  };
  const save = (d: RubricDraft) => act(async () => {
    const created = await api<Rubric>("/rubrics", { method: "POST", json: d });
    await load();
    setDraft(null);
    setShown(created);
  }, "บันทึกเป็นรุ่นใหม่แล้ว (ยังไม่เปิดใช้) ตรวจแล้วกด \"เปิดใช้\" ในตารางด้านบน");

  return (
    <div className="course-workspace dashboard-page">
      {message && <p className={`form-message ${message.error ? "is-error" : ""}`} role="status">{message.text}</p>}

      <section className="system-card">
        <h3>รุ่นของแบบประเมิน</h3>
        <div className="course-table-wrap"><table className="result-table progress-table rubric-table">
          <thead><tr><th>รุ่น</th><th>ชื่อ</th><th>ข้อ / ข้อย่อย</th><th>คะแนนรวม</th><th>ใช้ประเมินแล้ว</th><th>สถานะ</th><th /></tr></thead>
          <tbody>
            {list === null && <tr><td colSpan={7} className="muted">กำลังโหลด…</td></tr>}
            {list?.map((r) => (
              <tr key={r.id} className={shown?.id === r.id && !draft ? "is-selected" : ""}>
                <td><b>{r.version}</b></td>
                <td>{r.name}<small className="muted">{thaiDate(r.created_at)}</small></td>
                <td>{r.criteria_count} / {r.item_count}</td>
                <td>{score(r.total)}</td>
                <td>{r.evaluation_count} ครั้ง</td>
                <td>{r.is_active ? <span className="feedback-status has-feedback">✓ ใช้อยู่</span> : <span className="feedback-status">ไม่ได้ใช้</span>}</td>
                <td><span className="row-actions">
                  <button type="button" className="secondary" onClick={() => open(r.id)} disabled={pending}>ดู</button>
                  <button type="button" className="secondary" disabled={pending}
                    onClick={async () => { const full = await api<Rubric>(`/rubrics/${r.id}`); setShown(null); setDraft(toDraft(full)); }}>คัดลอกเป็นรุ่นใหม่</button>
                  {!r.is_active && <button type="button" onClick={() => activate(r)} disabled={pending}>เปิดใช้</button>}
                  {!r.is_active && r.evaluation_count === 0 && <button type="button" className="secondary danger" onClick={() => remove(r)} disabled={pending}>ลบ</button>}
                </span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      {shown && !draft && <RubricView key={shown.id} rubric={shown} onChanged={setShown} />}
      {draft && <RubricEditor initial={draft} pending={pending} onCancel={() => setDraft(null)} onSave={save} />}
    </div>
  );
}

function RubricView({ rubric, onChanged }: { rubric: Rubric; onChanged: (r: Rubric) => void }) {
  return (
    <section className="system-card">
      <p className="card-label">รุ่นที่ {rubric.version}</p>
      <h3>{rubric.name}</h3>
      {rubric.criteria.map((c, n) => (
        <div key={c.number} className="rubric-view-crit">
          {(n === 0 || c.section !== rubric.criteria[n - 1].section) && <h4 className="eval-section">{c.section}</h4>}
          <h5><span>{c.number}. {c.title}{c.form && <small className="muted"> · แบบ {c.form}</small>}</span><b>{score(c.max_score)} คะแนน</b></h5>
          <ul>{c.items.map((i) => <li key={i.id}><span>{i.code} {i.title}</span><b>{score(i.max_score)}</b></li>)}</ul>
          <CriterionPhrases rubricId={rubric.id} criterion={c} onChanged={onChanged} />
        </div>
      ))}
    </section>
  );
}

/** The comments evaluators can press for a point. They carry no score, so they may change on a version in use. */
function CriterionPhrases({ rubricId, criterion, onChanged }: { rubricId: string; criterion: RubricCriterion; onChanged: (r: Rubric) => void }) {
  const [text, setText] = useState<Record<keyof Phrases, string> | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const { phrases } = criterion;

  async function save() {
    if (!text) return;
    setPending(true);
    setError("");
    const json = Object.fromEntries(TONES.map(({ tone }) => [tone, text[tone].split("\n").map((l) => l.trim()).filter(Boolean)]));
    try {
      onChanged(await api<Rubric>(`/rubrics/${rubricId}/criteria/${criterion.number}/phrases`, { method: "PUT", json }));
      setText(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  if (!text) return (
    <div className="phrase-view">
      {TONES.map(({ tone, label }) => <div key={tone}><b>{label}:</b> {phrases[tone].join(" · ") || "–"}</div>)}
      <button type="button" className="secondary" aria-label={`แก้คำที่ใช้บ่อย ข้อ ${criterion.number}`}
        onClick={() => setText({ good: phrases.good.join("\n"), fair: phrases.fair.join("\n"), improve: phrases.improve.join("\n") })}>แก้คำที่ใช้บ่อย</button>
    </div>
  );
  return (
    <div className="phrase-edit">
      {TONES.map(({ tone, label }) => (
        <label key={tone}>{label} (บรรทัดละ 1 คำ)
          <textarea rows={5} value={text[tone]} onChange={(e) => setText({ ...text, [tone]: e.target.value })} />
        </label>
      ))}
      {error && <p className="login-error" role="alert">{error}</p>}
      <div>
        <button type="button" disabled={pending} onClick={save}>{pending ? "กำลังบันทึก…" : "บันทึกคำ"}</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setText(null); setError(""); }}>ยกเลิก</button>
      </div>
    </div>
  );
}

function RubricEditor({ initial, pending, onCancel, onSave }: {
  initial: RubricDraft; pending: boolean; onCancel: () => void; onSave: (d: RubricDraft) => void;
}) {
  const [d, setD] = useState<RubricDraft>(initial);
  const total = d.criteria.reduce((n, c) => n + c.items.reduce((m, i) => m + (Number(i.max_score) || 0), 0), 0);
  const ok = Math.abs(total - 100) < 1e-9;
  const set = (fn: (x: RubricDraft) => void) => setD((cur) => { const next = structuredClone(cur); fn(next); return next; });

  return (
    <section className="system-card rubric-editor">
      <h3>สร้างแบบประเมินรุ่นใหม่</h3>
      <p className="muted">แก้ชื่อข้อ คะแนนเต็ม (ทีละ 0.5) เพิ่มหรือลบข้อย่อย คะแนนเต็มรวมต้องเป็น 100 หมายเลขข้อจะเรียงให้อัตโนมัติ</p>
      <label className="rubric-name">ชื่อแบบประเมิน<input value={d.name} maxLength={200} onChange={(e) => set((x) => { x.name = e.target.value; })} /></label>

      {d.criteria.map((c, n) => {
        const sum = c.items.reduce((m, i) => m + (Number(i.max_score) || 0), 0);
        return (
          <fieldset key={n} className="rubric-edit-crit">
            <legend><span>{n + 1}</span>ข้อ {n + 1} · รวม {score(sum)} คะแนน</legend>
            <div className="rubric-edit-head">
              <label>หมวด<input value={c.section} maxLength={80} onChange={(e) => set((x) => { x.criteria[n].section = e.target.value; })} /></label>
              <label>แบบ<input value={c.form} maxLength={4} onChange={(e) => set((x) => { x.criteria[n].form = e.target.value; })} /></label>
              <label className="grow">ชื่อข้อ<input value={c.title} maxLength={300} onChange={(e) => set((x) => { x.criteria[n].title = e.target.value; })} /></label>
              <button type="button" className="secondary danger" disabled={d.criteria.length === 1}
                onClick={() => set((x) => { x.criteria.splice(n, 1); })}>ลบข้อ</button>
            </div>
            {c.items.map((it, k) => (
              <div key={k} className="rubric-edit-item">
                <span className="muted">{n + 1}.{k + 1}</span>
                <input aria-label={`ชื่อข้อย่อย ${n + 1}.${k + 1}`} value={it.title} maxLength={300}
                  onChange={(e) => set((x) => { x.criteria[n].items[k].title = e.target.value; })} />
                <input aria-label={`คะแนนเต็ม ${n + 1}.${k + 1}`} type="number" min={0.5} max={50} step={0.5} value={it.max_score}
                  onChange={(e) => set((x) => { x.criteria[n].items[k].max_score = Number(e.target.value); })} />
                <button type="button" className="secondary" aria-label={`ลบข้อย่อย ${n + 1}.${k + 1}`} disabled={c.items.length === 1}
                  onClick={() => set((x) => { x.criteria[n].items.splice(k, 1); })}>✕</button>
              </div>
            ))}
            <button type="button" className="secondary add-item" onClick={() => set((x) => { x.criteria[n].items.push({ title: "", max_score: 1 }); })}>+ เพิ่มข้อย่อย</button>
          </fieldset>
        );
      })}
      <button type="button" className="secondary add-item"
        onClick={() => set((x) => { x.criteria.push({ section: x.criteria.at(-1)?.section ?? "", form: "", title: "", items: [{ title: "", max_score: 1 }], phrases: { good: [], fair: [], improve: [] } }); })}>+ เพิ่มข้อประเมิน</button>

      <div className="eval-bar">
        <div><strong className={ok ? "" : "is-off"}>{score(total)}</strong><span>/ 100</span><small>{ok ? "คะแนนรวมครบ 100" : "คะแนนรวมต้องเป็น 100"}</small></div>
        <div className="eval-actions">
          <button type="button" className="secondary" onClick={onCancel} disabled={pending}>ยกเลิก</button>
          <button type="button" disabled={pending || !ok || !d.name.trim()} onClick={() => onSave(d)}>{pending ? "กำลังบันทึก…" : "บันทึกเป็นรุ่นใหม่"}</button>
        </div>
      </div>
    </section>
  );
}
