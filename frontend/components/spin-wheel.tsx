"use client";

import { useEffect, useRef, useState } from "react";
import { Undo2, UserRoundCheck } from "lucide-react";

export const COLORS = ["#17766d", "#2563a8", "#6d4bb0", "#b4304b", "#9a5b00", "#0f7c8c", "#4d7c0f", "#a3368a"];
const CONFETTI = ["#f5c451", "#17a398", "#6d4bb0", "#e0607e", "#3b82c4", "#f08a4b"];
const BULBS = 28;
/** How long a drawn name stays up when the wheel goes on by itself. */
export const AUTO_MS = 1600;

export type Slice = { id: string; label: string };
type Turn = { deg: number; ms: number; ease: string };

/** A fair pick: a random index from the browser's crypto source. */
export function pick(n: number) {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n;
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The wheel's movement. It teases: it all but stops on one name, then slips to another. The name is drawn
 * (fairly) before the wheel moves, so the tease never changes who is picked.
 */
export function useSpin() {
  const [turn, setTurn] = useState<Turn>({ deg: 0, ms: 0, ease: "linear" });
  const [spinning, setSpinning] = useState(false);
  const [tease, setTease] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /** The index of the drawn slice once the wheel has stopped, or null if the wheel was closed meanwhile. */
  async function draw(slices: Slice[]): Promise<number | null> {
    const n = slices.length;
    const k = pick(n);
    const size = 360 / n;
    // the rotation that brings a point of slice i (0 = its start, 1 = its end) under the pointer
    const at = (i: number, part: number) => 360 - (((i % n) + n) % n + part) * size;
    const forward = (from: number, to: number) => from + ((((to - from) % 360) + 360) % 360);
    setSpinning(true);
    const move = async (deg: number, ms: number, ease: string) => { setTurn({ deg, ms, ease }); await wait(ms); return alive.current; };

    if (n > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // turning on brings lower-numbered slices up: the decoy sits just before the chosen name, or just after it
      const back = n > 2 && pick(3) === 0;
      const decoy = (back ? k - 1 + n : k + 1 + (n > 4 ? pick(2) : 0)) % n;
      const stop = forward(turn.deg, at(decoy, back ? 0.86 : 0.2)) + 6 * 360;
      if (!(await move(stop, 4300, "cubic-bezier(.12,.72,.1,1)"))) return null;
      setTease(`${slices[decoy].label}?`);
      await wait(750);
      if (!alive.current) return null;
      setTease("ยังไม่ใช่…");
      const goal = at(k, 0.5);
      const slip = back ? stop - ((((stop - goal) % 360) + 360) % 360) : forward(stop, goal);
      if (!(await move(slip, 1250, "cubic-bezier(.5,-.25,.3,1.25)"))) return null;
      await wait(250);
    } else {
      setTurn({ deg: at(k, 0.5), ms: 0, ease: "linear" });
      await wait(300);
    }
    if (!alive.current) return null;
    setTease("");
    setSpinning(false);
    return k;
  }
  return { turn, spinning, tease, draw };
}

export function Wheel({ slices, turn, spinning }: { slices: Slice[]; turn: Turn; spinning: boolean }) {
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
export function WinnerCard({ name, badge, acceptNote, keepNote, saving, onAccept, onKeep }: {
  name: string; badge: string; acceptNote: string; keepNote: string; saving: boolean; onAccept: () => void; onKeep: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="wheel-winner" aria-label={`ได้ ${name}`} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); if (!saving) onKeep(); }}>
      <div className="wheel-confetti" aria-hidden>
        {Array.from({ length: 26 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 7) * 70}ms`, rotate: `${(i * 47) % 180}deg` }} />
        ))}
      </div>
      <p>คนที่ได้คือ</p>
      <h2>{name}</h2>
      <span className="wheel-winner-group">{badge}</span>
      <div className="wheel-winner-actions">
        <button type="button" autoFocus onClick={onAccept} disabled={saving}><UserRoundCheck size={19} aria-hidden /> {saving ? "กำลังบันทึก…" : "ปิดและเอาชื่อออก"}<small>{acceptNote}</small></button>
        <button type="button" className="secondary" onClick={onKeep} disabled={saving}><Undo2 size={19} aria-hidden /> เก็บชื่อไว้<small>{keepNote}</small></button>
      </div>
    </dialog>
  );
}
