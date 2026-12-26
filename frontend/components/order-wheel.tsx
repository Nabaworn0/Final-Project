"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { AUTO_MS, pick, useSpin, Wheel, WinnerCard } from "@/components/spin-wheel";
import { api, type ExamKind, type ExamRoom, type ExamStudent } from "@/lib/api";

/** Who teaches together: one student in the midterm, a pair in the final. */
type Unit = { id: string; label: string; name: string; order: number | null };

function unitsOf(kind: ExamKind, students: ExamStudent[]): Unit[] {
  const units = new Map<string, ExamStudent[]>();
  for (const s of [...students].sort((a, b) => a.seq - b.seq)) {
    const key = kind === "final" && s.final_team ? `team-${s.final_team}` : s.enrollment_id;
    units.set(key, [...(units.get(key) ?? []), s]);
  }
  return [...units.values()].map((members) => ({
    id: members[0].enrollment_id, order: members[0].order,
    label: members.length > 1 ? `คู่ ${members[0].final_team} ${members.map((s) => s.full_name.split(" ")[0]).join(" + ")}` : members[0].full_name,
    name: members.map((s) => s.full_name).join(" + "),
  }));
}

/** Draw the order in which an exam group teaches: the first name drawn teaches first. Every name is saved as it is taken. */
export function OrderWheel({ kind, room, onChange }: { kind: ExamKind; room: ExamRoom; onChange: () => void }) {
  const units = unitsOf(kind, room.students);
  // kept here, not read back from the room: the next spin need not wait for it to reload
  const [order, setOrder] = useState<string[]>(() => units.filter((u) => u.order !== null).sort((a, b) => a.order! - b.order!).map((u) => u.id));
  const { turn, spinning, tease, draw } = useSpin();
  const [auto, setAuto] = useState(false);
  const [winner, setWinner] = useState<Unit | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const drawn = order.map((id) => units.find((u) => u.id === id)).filter((u) => u !== undefined);
  const left = units.filter((u) => !order.includes(u.id));
  const next = drawn.length + 1;
  const busy = spinning || saving || winner !== null;
  const who = kind === "final" ? "คู่" : "คน";

  async function save(ids: string[]) {
    setSaving(true);
    setError("");
    try {
      await api(`/exam-rooms/${room.id}/order`, { method: "PUT", json: { enrollment_ids: ids } });
      setOrder(ids);
      onChange();
    } catch (e) {
      setError((e as Error).message);
      setAuto(false);
    } finally {
      setSaving(false);
      setWinner(null);
    }
  }
  const ids = drawn.map((u) => u.id);
  async function spin() {
    if (busy || !left.length) return;
    setError("");
    const k = await draw(left);
    if (k !== null) setWinner(left[k]);
  }
  const accept = () => { if (winner && !saving) save([...ids, winner.id]); };
  const keep = () => { setWinner(null); setAuto(false); };
  function drawAll() {
    const rest = left.map((u) => u.id);
    const out: string[] = [];
    while (rest.length) out.push(...rest.splice(pick(rest.length), 1));
    save([...ids, ...out]);
  }
  async function clear() {
    if (await askConfirm({
      title: "ล้างลำดับแล้วจัดใหม่?", target: `กลุ่มสอบ ${room.number}`, tone: "warn", icon: RotateCcw, confirmLabel: "ล้างลำดับ",
      note: "นักศึกษายังอยู่ในกลุ่มเดิม",
    })) save([]);
  }

  // "หมุนจนครบ": take each name after a moment, then spin again
  useEffect(() => {
    if (!auto || spinning || saving) return;
    const t = setTimeout(() => {
      if (winner) accept();
      else if (!left.length) setAuto(false);
      else spin();
    }, winner ? AUTO_MS : left.length ? 500 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, spinning, saving, winner, order]);

  const locked = busy || auto;
  return (
    <div className="group-wheel">
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      <div className="wheel-layout">
        <div className="wheel-stage">
          <Wheel slices={left} turn={turn} spinning={spinning} />
          <p className="wheel-tease" aria-hidden>{tease}</p>
        </div>
        <div className="wheel-side">
          <p className="wheel-note">{left.length ? <>หมุนหา <strong>ลำดับที่ {next}</strong> · เหลือ {left.length} {who}</> : <strong>จัดลำดับครบแล้ว</strong>}</p>
          {left.length > 0 && (
            <div className="wheel-actions">
              <button type="button" onClick={spin} disabled={locked}>{spinning && !auto ? "กำลังหมุน…" : "หมุน"}</button>
              {auto ? <button type="button" className="secondary" onClick={() => setAuto(false)}>หยุด</button>
                : <button type="button" className="secondary" onClick={() => setAuto(true)} disabled={busy}>หมุนจนครบ</button>}
              <button type="button" className="secondary" onClick={drawAll} disabled={locked}>สุ่มทีเดียว</button>
            </div>
          )}
          {drawn.length > 0 && (
            <ol className="wheel-groups is-order" aria-label="ลำดับสอบ">
              {drawn.map((u, n) => <li key={u.id}><b>{n + 1}</b><span>{u.name}</span></li>)}
            </ol>
          )}
          {drawn.length > 0 && <button type="button" className="danger-link" onClick={clear} disabled={locked}>ล้างลำดับแล้วจัดใหม่</button>}
        </div>
      </div>
      {winner && <WinnerCard name={winner.name} badge={`ลำดับที่ ${next}`} acceptNote={`สอบลำดับที่ ${next}`} keepNote="ยังไม่ได้ลำดับ" saving={saving} onAccept={accept} onKeep={keep} />}
    </div>
  );
}
