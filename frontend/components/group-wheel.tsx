"use client";

import { useEffect, useRef, useState } from "react";
import { UserMinus } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, type Cohort, type User } from "@/lib/api";

const COLORS = ["#17766d", "#2563a8", "#6d4bb0", "#b4304b", "#9a5b00", "#0f7c8c", "#4d7c0f", "#a3368a"];
const SPIN_MS = 4200;

type Slice = { id: string; label: string };

/** A fair pick: a random index from the browser's crypto source. */
function pick(n: number) {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n;
}

/**
 * Spin to fill the groups of a room: each spin draws one name and puts it where it is needed (a student
 * into the smallest group, an instructor onto the first group without one). Drag a name afterwards to change it.
 */
export function GroupWheel({ cohort, instructors, onChange, onError }: {
  cohort: Cohort; instructors: User[]; onChange: () => void; onError: (m: string) => void;
}) {
  const [mode, setMode] = useState<"students" | "instructors">("students");
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [result, setResult] = useState<string>("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // the room as it was when the last name was drawn: the next spin waits for the reloaded room
  const pickedFrom = useRef<Cohort | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const groups = [...cohort.groups].sort((a, b) => a.number - b.number);
  const sizes = new Map(groups.map((g) => [g.id, cohort.students.filter((s) => s.group_number === g.number).length]));
  const leading = new Set(groups.filter((g) => g.instructor).map((g) => g.instructor!.id));

  const slices: Slice[] = mode === "students"
    ? cohort.students.filter((s) => s.group_number === null).map((s) => ({ id: s.student.id, label: s.student.full_name }))
    : instructors.filter((u) => !leading.has(u.id)).map((u) => ({ id: u.id, label: u.full_name }));
  const target = mode === "students"
    ? [...groups].sort((a, b) => (sizes.get(a.id)! - sizes.get(b.id)!) || a.number - b.number)[0]
    : groups.find((g) => !g.instructor);
  const blocked = !groups.length ? "ยังไม่มีกลุ่ม — กด “เพิ่มกลุ่ม” ก่อน"
    : !slices.length ? (mode === "students" ? "นักศึกษาทุกคนมีกลุ่มแล้ว" : "ไม่มีอาจารย์ที่ยังว่างเหลือ")
    : !target ? "ทุกกลุ่มมีอาจารย์แล้ว" : "";

  function spin() {
    if (spinning || blocked || !target) { setAuto(false); return; }
    const n = slices.length;
    const k = pick(n);
    const chosen = slices[k];
    const slice = 360 / n;
    // land the middle of slice k under the pointer at the top, after a few full turns
    const goal = (360 - (k * slice + slice / 2)) % 360;
    const now = ((rotation % 360) + 360) % 360;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRotation(rotation + (reduce ? 0 : 5 * 360) + ((goal - now + 360) % 360));
    setSpinning(true);
    setResult("");
    pickedFrom.current = cohort;
    timer.current = setTimeout(async () => {
      try {
        if (mode === "students") {
          await api(`/cohorts/${cohort.id}/students/${chosen.id}`, { method: "PATCH", json: { group_id: target.id } });
        } else {
          await api(`/groups/${target.id}`, { method: "PATCH", json: { instructor_id: chosen.id } });
        }
        setResult(`${chosen.label} → กลุ่มที่ ${target.number}`);
        onChange();
      } catch (e) {
        onError((e as Error).message);
        setAuto(false);
      } finally {
        setSpinning(false);
      }
    }, reduce ? 400 : SPIN_MS);
  }

  // "หมุนจนครบ": spin again once the room has reloaded with the last pick in it
  useEffect(() => {
    if (!auto || spinning || cohort === pickedFrom.current) return;
    // all done: switch "หมุนจนครบ" off (from a timer, not during the render pass)
    const t = setTimeout(() => (blocked ? setAuto(false) : spin()), blocked ? 0 : 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, spinning, cohort]);

  async function resetStudents() {
    const grouped = cohort.students.filter((s) => s.group_number !== null);
    if (!grouped.length || !(await askConfirm({
      title: "นำทุกคนออกจากกลุ่ม?", tone: "warn", icon: UserMinus, confirmLabel: "นำออกทั้งหมด",
      note: `นักศึกษา ${grouped.length} คนจะกลับไปเป็นยังไม่มีกลุ่ม เพื่อสุ่มใหม่`,
    }))) return;
    try {
      for (const s of grouped) await api(`/cohorts/${cohort.id}/students/${s.student.id}`, { method: "PATCH", json: { group_id: null } });
      onChange();
    } catch (e) { onError((e as Error).message); }
  }

  const size = 340;
  const c = size / 2;
  const r = c - 6;
  const point = (deg: number, radius = r) => [c + radius * Math.sin((deg * Math.PI) / 180), c - radius * Math.cos((deg * Math.PI) / 180)];
  const n = slices.length;
  const fontSize = n > 24 ? 9 : n > 14 ? 11 : 13;

  return (
    <div className="group-wheel">
      <div className="segmented" role="group" aria-label="สุ่มอะไร">
        <button type="button" aria-pressed={mode === "students"} className={mode === "students" ? "is-on" : ""} disabled={spinning || auto}
          onClick={() => { setMode("students"); setResult(""); }}>สุ่มนักศึกษาเข้ากลุ่ม</button>
        <button type="button" aria-pressed={mode === "instructors"} className={mode === "instructors" ? "is-on" : ""} disabled={spinning || auto}
          onClick={() => { setMode("instructors"); setResult(""); }}>สุ่มอาจารย์ประจำกลุ่ม</button>
      </div>

      <div className="wheel-layout">
        <div className="wheel-stage">
          <span className="wheel-pointer" aria-hidden />
          <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`วงล้อ ${n} ชื่อ`}>
            <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: "50% 50%", transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(.12,.7,.08,1)` : "none" }}>
              {n === 0 && <circle cx={c} cy={c} r={r} fill="#eef3f2" />}
              {n === 1 && <circle cx={c} cy={c} r={r} fill={COLORS[0]} />}
              {n > 1 && slices.map((s, i) => {
                const a0 = (i * 360) / n;
                const a1 = ((i + 1) * 360) / n;
                const [x0, y0] = point(a0);
                const [x1, y1] = point(a1);
                return <path key={s.id} d={`M${c},${c} L${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1} Z`} fill={COLORS[i % COLORS.length]} stroke="#fff" strokeWidth={2} />;
              })}
              {slices.map((s, i) => {
                const mid = ((i + 0.5) * 360) / n;
                const [x, y] = point(mid, r * 0.6);
                const label = s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label;
                return (
                  <text key={s.id} x={x} y={y} fill="#fff" fontSize={fontSize} fontWeight={600} textAnchor="middle" dominantBaseline="middle"
                    transform={`rotate(${mid - 90} ${x} ${y})`}>{label}</text>
                );
              })}
            </g>
            <circle cx={c} cy={c} r={22} fill="#fff" stroke="#12323f" strokeWidth={3} />
          </svg>
        </div>

        <div className="wheel-side">
          {blocked ? <p className="wheel-note">{blocked}</p> : (
            <p className="wheel-note">รอบนี้: <strong>{mode === "students" ? "นักศึกษา" : "อาจารย์"} {n} คน</strong> → <strong>กลุ่มที่ {target!.number}</strong></p>
          )}
          <div className="wheel-actions">
            <button type="button" onClick={() => spin()} disabled={spinning || auto || !!blocked}>{spinning && !auto ? "กำลังหมุน…" : "หมุน"}</button>
            {auto
              ? <button type="button" className="secondary" onClick={() => setAuto(false)}>หยุด</button>
              : <button type="button" className="secondary" onClick={() => { setAuto(true); }} disabled={spinning || !!blocked}>หมุนจนครบ</button>}
          </div>
          <p className="wheel-result" aria-live="polite">{result}</p>
          <ul className="wheel-groups">
            {groups.map((g) => (
              <li key={g.id}><b>กลุ่มที่ {g.number}</b><span>{sizes.get(g.id)} คน · {g.instructor?.full_name ?? "ยังไม่มีอาจารย์"}</span></li>
            ))}
          </ul>
          {mode === "students" && <button type="button" className="danger-link" onClick={resetStudents} disabled={spinning || auto}>นำทุกคนออกจากกลุ่มเพื่อสุ่มใหม่</button>}
        </div>
      </div>
    </div>
  );
}
