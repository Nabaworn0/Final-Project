"use client";

import { useEffect, useRef, useState } from "react";
import { Disc3, Shuffle, Undo2, UserMinus, UserRoundCheck } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { api, type Cohort, type User } from "@/lib/api";

const COLORS = ["#17766d", "#2563a8", "#6d4bb0", "#b4304b", "#9a5b00", "#0f7c8c", "#4d7c0f", "#a3368a"];
const CONFETTI = ["#f5c451", "#17a398", "#6d4bb0", "#e0607e", "#3b82c4", "#f08a4b"];
const BULBS = 28;
const AUTO_MS = 1600;

type Slice = { id: string; label: string };
type Turn = { deg: number; ms: number; ease: string };
type Winner = Slice & { groupId: string; groupNumber: number };

/** A fair pick: a random index from the browser's crypto source. */
function pick(n: number) {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fill the groups of a room at random, one name per spin or everyone at once. A name goes where it is
 * needed: a student into the smallest group, an instructor onto the first group without one.
 *
 * The wheel teases: it all but stops on one name, then slips to another. The name is drawn (fairly)
 * before the wheel moves, so the tease never changes who is picked.
 */
export function GroupWheel({ cohort, instructors, onChange, onError }: {
  cohort: Cohort; instructors: User[]; onChange: () => void; onError: (m: string) => void;
}) {
  const [who, setWho] = useState<"students" | "instructors">("students");
  const [how, setHow] = useState<"wheel" | "all">("wheel");
  const [turn, setTurn] = useState<Turn>({ deg: 0, ms: 0, ease: "linear" });
  const [spinning, setSpinning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [tease, setTease] = useState("");
  const [winner, setWinner] = useState<Winner | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // the room a name was just saved from: wait for the reloaded room before the next spin
  const [savedFrom, setSavedFrom] = useState<Cohort | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const groups = [...cohort.groups].sort((a, b) => a.number - b.number);
  const members = (number: number) => cohort.students.filter((s) => s.group_number === number);
  const leading = new Set(groups.filter((g) => g.instructor).map((g) => g.instructor!.id));

  const slices: Slice[] = who === "students"
    ? cohort.students.filter((s) => s.group_number === null).map((s) => ({ id: s.student.id, label: s.student.full_name }))
    : instructors.filter((u) => !leading.has(u.id)).map((u) => ({ id: u.id, label: u.full_name }));
  const target = who === "students"
    ? [...groups].sort((a, b) => (members(a.number).length - members(b.number).length) || a.number - b.number)[0]
    : groups.find((g) => !g.instructor);
  const blocked = !groups.length ? "ยังไม่มีกลุ่ม — กด “เพิ่มกลุ่ม” ก่อน"
    : !slices.length ? (who === "students" ? "นักศึกษาทุกคนมีกลุ่มแล้ว" : "ไม่มีอาจารย์ที่ยังว่างเหลือ")
    : !target ? "ทุกกลุ่มมีอาจารย์แล้ว" : "";
  const reloading = savedFrom === cohort;
  const busy = spinning || saving || reloading || winner !== null;
  const n = slices.length;

  function fail(e: unknown) {
    setError((e as Error).message);
    onError((e as Error).message);
    setAuto(false);
  }

  async function spin() {
    if (busy || blocked || !target) return;
    const k = pick(n);
    const chosen = slices[k];
    const size = 360 / n;
    // the rotation that brings a point of slice i (0 = its start, 1 = its end) under the pointer
    const at = (i: number, part: number) => 360 - (((i % n) + n) % n + part) * size;
    const forward = (from: number, to: number) => from + ((((to - from) % 360) + 360) % 360);
    setError("");
    setSpinning(true);
    const move = async (deg: number, ms: number, ease: string) => { setTurn({ deg, ms, ease }); await wait(ms); return alive.current; };

    if (n > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // turning on brings lower-numbered slices up: the decoy sits just before the chosen name, or just after it
      const back = n > 2 && pick(3) === 0;
      const decoy = (back ? k - 1 + n : k + 1 + (n > 4 ? pick(2) : 0)) % n;
      const stop = forward(turn.deg, at(decoy, back ? 0.86 : 0.2)) + 6 * 360;
      if (!(await move(stop, 4300, "cubic-bezier(.12,.72,.1,1)"))) return;
      setTease(`${slices[decoy].label}?`);
      await wait(750);
      if (!alive.current) return;
      setTease("ยังไม่ใช่…");
      const goal = at(k, 0.5);
      const slip = back ? stop - ((((stop - goal) % 360) + 360) % 360) : forward(stop, goal);
      if (!(await move(slip, 1250, "cubic-bezier(.5,-.25,.3,1.25)"))) return;
      await wait(250);
    } else {
      setTurn({ deg: at(k, 0.5), ms: 0, ease: "linear" });
      await wait(300);
    }
    if (!alive.current) return;
    setTease("");
    setSpinning(false);
    setWinner({ ...chosen, groupId: target.id, groupNumber: target.number });
  }

  /** Close the name card and take the name off the wheel: it goes into its group. */
  async function accept() {
    if (!winner || saving) return;
    setSaving(true);
    try {
      if (who === "students") await api(`/cohorts/${cohort.id}/students/${winner.id}`, { method: "PATCH", json: { group_id: winner.groupId } });
      else await api(`/groups/${winner.groupId}`, { method: "PATCH", json: { instructor_id: winner.id } });
      setSavedFrom(cohort);
      onChange();
    } catch (e) {
      fail(e);
    } finally {
      setWinner(null);
      setSaving(false);
    }
  }

  /** Close the name card and leave the name on the wheel: nothing is saved. */
  function keep() {
    setWinner(null);
    setAuto(false);
  }

  // "หมุนจนครบ": take each name after a moment, then spin again once the room has reloaded
  useEffect(() => {
    if (!auto || spinning || saving || reloading) return;
    const t = setTimeout(() => {
      if (winner) accept();
      else if (blocked) setAuto(false);
      else spin();
    }, winner ? AUTO_MS : blocked ? 0 : 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, spinning, saving, reloading, winner, cohort]);

  /** Everyone without a group gets one in a single press. */
  async function placeAll() {
    if (busy || blocked) return;
    setError("");
    setSaving(true);
    try {
      if (who === "students") await Promise.all([api(`/cohorts/${cohort.id}/random-groups`, { method: "POST" }), wait(900)]);
      else {
        const left = [...slices];
        for (const g of groups.filter((x) => !x.instructor)) {
          if (!left.length) break;
          const [u] = left.splice(pick(left.length), 1);
          await api(`/groups/${g.id}`, { method: "PATCH", json: { instructor_id: u.id } });
        }
      }
      setSavedFrom(cohort);
    } catch (e) {
      fail(e);
    } finally {
      onChange();
      setSaving(false);
    }
  }

  async function resetStudents() {
    const grouped = cohort.students.filter((s) => s.group_number !== null);
    if (!grouped.length || !(await askConfirm({
      title: "นำทุกคนออกจากกลุ่ม?", tone: "warn", icon: UserMinus, confirmLabel: "นำออกทั้งหมด",
      note: `นักศึกษา ${grouped.length} คนจะกลับไปเป็นยังไม่มีกลุ่ม เพื่อสุ่มใหม่`,
    }))) return;
    try {
      for (const s of grouped) await api(`/cohorts/${cohort.id}/students/${s.student.id}`, { method: "PATCH", json: { group_id: null } });
    } catch (e) { fail(e); }
    onChange();
  }

  const locked = busy || auto;
  return (
    <div className="group-wheel">
      <div className="wheel-options">
        <div className="wheel-switch" role="group" aria-label="วิธีสุ่ม">
          <button type="button" aria-pressed={how === "wheel"} disabled={locked} onClick={() => setHow("wheel")}><Disc3 size={18} aria-hidden /> หมุนทีละคน</button>
          <button type="button" aria-pressed={how === "all"} disabled={locked} onClick={() => setHow("all")}><Shuffle size={18} aria-hidden /> สุ่มทีเดียวทุกคน</button>
        </div>
        <div className="wheel-switch is-quiet" role="group" aria-label="สุ่มใคร">
          <button type="button" aria-pressed={who === "students"} disabled={locked} onClick={() => setWho("students")}>นักศึกษา</button>
          <button type="button" aria-pressed={who === "instructors"} disabled={locked} onClick={() => setWho("instructors")}>อาจารย์ประจำกลุ่ม</button>
        </div>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}

      {how === "wheel" ? (
        <div className="wheel-layout">
          <div className="wheel-stage">
            <Wheel slices={slices} turn={turn} spinning={spinning} />
            <p className="wheel-tease" aria-hidden>{tease}</p>
          </div>
          <div className="wheel-side">
            <p className="wheel-note">{blocked || <>รอบนี้: <strong>{who === "students" ? "นักศึกษา" : "อาจารย์"} {n} คน</strong> → <strong>กลุ่มที่ {target!.number}</strong></>}</p>
            <div className="wheel-actions">
              <button type="button" onClick={spin} disabled={locked || !!blocked}>{spinning && !auto ? "กำลังหมุน…" : "หมุน"}</button>
              {auto
                ? <button type="button" className="secondary" onClick={() => setAuto(false)}>หยุด</button>
                : <button type="button" className="secondary" onClick={() => setAuto(true)} disabled={busy || !!blocked}>หมุนจนครบ</button>}
            </div>
            <ul className="wheel-groups">
              {groups.map((g) => (
                <li key={g.id}><b>กลุ่มที่ {g.number}</b><span>{members(g.number).length} คน · {g.instructor?.full_name ?? "ยังไม่มีอาจารย์"}</span></li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="shuffle-all">
          <div className={`shuffle-hero${saving ? " is-busy" : ""}`}>
            <Shuffle size={34} aria-hidden />
            <p aria-live="polite">{saving ? "กำลังสุ่ม…" : blocked || (who === "students"
              ? <>นักศึกษาที่ยังไม่มีกลุ่ม <strong>{n} คน</strong> จะถูกแบ่งลง <strong>{groups.length} กลุ่ม</strong> ให้จำนวนใกล้เคียงกัน</>
              : <>สุ่มอาจารย์ให้ <strong>{groups.filter((g) => !g.instructor).length} กลุ่ม</strong> ที่ยังไม่มีอาจารย์</>)}</p>
            {!blocked && <button type="button" onClick={placeAll} disabled={busy}>สุ่มทุกคนเลย</button>}
          </div>
          <div className="shuffle-groups">
            {groups.map((g, i) => (
              <section key={g.id} style={{ "--g": COLORS[i % COLORS.length] } as React.CSSProperties}>
                <h3>กลุ่มที่ {g.number} <small>{members(g.number).length} คน</small></h3>
                <p>{g.instructor?.full_name ?? "ยังไม่มีอาจารย์"}</p>
                <ul>{members(g.number).map((s) => <li key={s.student.id}>{s.student.full_name}</li>)}</ul>
              </section>
            ))}
          </div>
        </div>
      )}

      {who === "students" && <button type="button" className="danger-link" onClick={resetStudents} disabled={locked}>นำทุกคนออกจากกลุ่มเพื่อสุ่มใหม่</button>}
      {winner && <WinnerCard winner={winner} saving={saving} onAccept={accept} onKeep={keep} />}
    </div>
  );
}

function Wheel({ slices, turn, spinning }: { slices: Slice[]; turn: Turn; spinning: boolean }) {
  const size = 400;
  const c = size / 2;
  const r = 166;
  const n = slices.length;
  const fontSize = n > 24 ? 10 : n > 14 ? 12 : 14;
  // rounded so the server and the browser write the same markup
  const point = (deg: number, radius = r) => [c + radius * Math.sin((deg * Math.PI) / 180), c - radius * Math.cos((deg * Math.PI) / 180)].map((v) => Math.round(v * 100) / 100);
  // neighbours never share a colour, also where the last slice meets the first
  const color = (i: number) => COLORS[i === n - 1 && n > 1 && i % COLORS.length === 0 ? 3 : i % COLORS.length];
  return (
    <svg className={`wheel${spinning ? " is-spinning" : ""}`} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`วงล้อ ${n} ชื่อ`}>
      <defs>
        <linearGradient id="wheel-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8f6fd6" /><stop offset=".5" stopColor="#4c3190" /><stop offset="1" stopColor="#7a55c7" />
        </linearGradient>
        <linearGradient id="wheel-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a8" /><stop offset="1" stopColor="#e2a52b" />
        </linearGradient>
        <radialGradient id="wheel-shade">
          <stop offset=".1" stopColor="#fff" stopOpacity=".3" /><stop offset=".6" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".24" />
        </radialGradient>
      </defs>
      <circle cx={c} cy={c} r={194} fill="url(#wheel-rim)" />
      <circle cx={c} cy={c} r={r + 4} fill="none" stroke="url(#wheel-gold)" strokeWidth={5} />
      {Array.from({ length: BULBS }, (_, i) => {
        const [x, y] = point((i * 360) / BULBS, 182);
        return <circle key={i} className={`wheel-bulb${i % 2 ? " is-odd" : ""}`} cx={x} cy={y} r={4.5} />;
      })}
      <g style={{ transform: `rotate(${turn.deg}deg)`, transformOrigin: "50% 50%", transition: turn.ms ? `transform ${turn.ms}ms ${turn.ease}` : "none" }}>
        {n < 2 && <circle cx={c} cy={c} r={r} fill={n ? COLORS[0] : "#dfe8e6"} />}
        {n > 1 && slices.map((s, i) => {
          const [x0, y0] = point((i * 360) / n);
          const [x1, y1] = point(((i + 1) * 360) / n);
          return <path key={s.id} d={`M${c},${c} L${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1} Z`} fill={color(i)} stroke="#ffffffb3" strokeWidth={1.5} />;
        })}
        {slices.map((s, i) => {
          const mid = ((i + 0.5) * 360) / n;
          const [x, y] = point(mid, r * 0.62);
          return (
            <text key={s.id} x={x} y={y} fill="#fff" fontSize={fontSize} fontWeight={600} textAnchor="middle" dominantBaseline="middle"
              transform={`rotate(${Math.round((mid - 90) * 100) / 100} ${x} ${y})`}>{s.label.length > 17 ? `${s.label.slice(0, 16)}…` : s.label}</text>
          );
        })}
      </g>
      <circle cx={c} cy={c} r={r} fill="url(#wheel-shade)" pointerEvents="none" />
      <circle cx={c} cy={c} r={30} fill="url(#wheel-gold)" />
      <circle cx={c} cy={c} r={23} fill="#4c3190" />
      <path d="M200 186l4.2 9 9.8 1.2-7.2 6.8 1.9 9.7-8.7-4.8-8.7 4.8 1.9-9.7-7.2-6.8 9.8-1.2z" fill="url(#wheel-gold)" />
      <path className="wheel-pointer" d="M200 50L183 14a17 17 0 1 1 34 0z" fill="url(#wheel-gold)" stroke="#fff" strokeWidth={3} strokeLinejoin="round" />
    </svg>
  );
}

/** The drawn name, over the wheel. Esc is the same as keeping the name. */
function WinnerCard({ winner, saving, onAccept, onKeep }: { winner: Winner; saving: boolean; onAccept: () => void; onKeep: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="wheel-winner" aria-label={`ได้ ${winner.label}`} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); if (!saving) onKeep(); }}>
      <div className="wheel-confetti" aria-hidden>
        {Array.from({ length: 26 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 7) * 70}ms`, rotate: `${(i * 47) % 180}deg` }} />
        ))}
      </div>
      <p>คนที่ได้คือ</p>
      <h2>{winner.label}</h2>
      <span className="wheel-winner-group">กลุ่มที่ {winner.groupNumber}</span>
      <div className="wheel-winner-actions">
        <button type="button" autoFocus onClick={onAccept} disabled={saving}><UserRoundCheck size={19} aria-hidden /> {saving ? "กำลังบันทึก…" : "ปิดและเอาชื่อออก"}<small>เข้ากลุ่มที่ {winner.groupNumber}</small></button>
        <button type="button" className="secondary" onClick={onKeep} disabled={saving}><Undo2 size={19} aria-hidden /> เก็บชื่อไว้<small>ยังไม่เข้ากลุ่ม</small></button>
      </div>
    </dialog>
  );
}
