"use client";

import { useEffect, useState } from "react";
import { Disc3, Shuffle, UserMinus } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { AUTO_MS, COLORS, pick, useSpin, wait, Wheel, WinnerCard, type Slice } from "@/components/spin-wheel";
import { api, type Cohort, type User } from "@/lib/api";

type Winner = Slice & { groupId: string; groupNumber: number };

/**
 * Fill the groups of a room at random, one name per spin or everyone at once. A name goes where it is
 * needed: a student into the smallest group, an instructor onto the first group without one.
 */
export function GroupWheel({ cohort, instructors, onChange, onError }: {
  cohort: Cohort; instructors: User[]; onChange: () => void; onError: (m: string) => void;
}) {
  const [who, setWho] = useState<"students" | "instructors">("students");
  const [how, setHow] = useState<"wheel" | "all">("wheel");
  const { turn, spinning, tease, draw } = useSpin();
  const [auto, setAuto] = useState(false);
  const [winner, setWinner] = useState<Winner | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // the room a name was just saved from: wait for the reloaded room before the next spin
  const [savedFrom, setSavedFrom] = useState<Cohort | null>(null);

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
    setError("");
    const k = await draw(slices);
    if (k !== null) setWinner({ ...slices[k], groupId: target.id, groupNumber: target.number });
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
      {winner && <WinnerCard name={winner.label} badge={`กลุ่มที่ ${winner.groupNumber}`} acceptNote={`เข้ากลุ่มที่ ${winner.groupNumber}`} keepNote="ยังไม่เข้ากลุ่ม" saving={saving} onAccept={accept} onKeep={keep} />}
    </div>
  );
}
