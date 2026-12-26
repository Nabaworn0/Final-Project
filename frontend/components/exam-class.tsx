"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { CalendarClock, NotebookPen, Pencil, RotateCcw, X } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";
import { Modal } from "@/components/modal";
import { useUser } from "@/components/session";
import {
  api, EVAL_STATUS_LABEL, EXAM_LABEL, ROOM_STATUS_LABEL, score, thaiDate,
  type ExamBoard, type ExamClass, type ExamRoom, type ExamStudent, type PairMode,
} from "@/lib/api";

type Act = (run: () => Promise<unknown>) => Promise<boolean>;
type Tab = "rooms" | "seats" | "pairs";

/** One class in one exam. The time and the students' form on top; below, one job at a time: the two rooms,
 * who sits where, and (final) the pairs. */
export function ExamClassView({ board, klass, onChanged }: { board: ExamBoard; klass: ExamClass; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const final = board.kind === "final";
  const everyone = [...klass.rooms.flatMap((r) => r.students), ...klass.unseated].sort((a, b) => a.seq - b.seq);
  const [tab, setTab] = useState<Tab>(klass.unseated.length === everyone.length ? "seats" : "rooms");
  const unpaired = everyone.filter((s) => !s.final_team).length;
  const tabs: { id: Tab; label: string; left?: number }[] = [
    { id: "rooms", label: "ห้องสอบ" },
    { id: "seats", label: "จัดนักศึกษาเข้าห้อง", left: klass.unseated.length },
    ...(final ? [{ id: "pairs" as const, label: "จับคู่", left: unpaired }] : []),
  ];

  const act: Act = async (run) => {
    setError("");
    setBusy(true);
    try {
      await run();
      onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (everyone.length === 0) return <p className="exam-hint">ห้องนี้ยังไม่มีนักศึกษา นำเข้ารายชื่อก่อนที่เมนู <Link href="/instructor/courses">รายชื่อ</Link></p>;
  const room = klass.rooms.find((r) => r.id === editing);

  return (
    <>
      {error && <div className="login-error" role="alert">{error}</div>}
      <section className="exam-setup">
        <StartTime key={klass.starts_at ?? ""} board={board} klass={klass} act={act} busy={busy} />
        <Entries board={board} klass={klass} students={everyone} act={act} busy={busy} />
      </section>
      <div className="exam-tabs" role="group" aria-label="ส่วนของการสอบ">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}{!!t.left && <span title={`เหลือ ${t.left} คน`}>{t.left}</span>}
          </button>
        ))}
      </div>
      {tab === "rooms" && (
        <section className="exam-rooms">
          {klass.rooms.map((r) => <RoomCard key={r.id} board={board} room={r} act={act} busy={busy} onEdit={() => setEditing(r.id)} />)}
        </section>
      )}
      {tab === "seats" && <Seats board={board} klass={klass} students={everyone} act={act} busy={busy} onEdit={setEditing} />}
      {tab === "pairs" && <Pairs mode={board.pair_mode} courseId={board.course_id} cohortId={klass.cohort_id} students={everyone} act={act} busy={busy} />}
      <Modal open={!!room} onClose={() => setEditing(null)} title={room ? `ห้องสอบ ${room.number}` : ""}>
        {room && <RoomForm board={board} klass={klass} room={room} onDone={() => { setEditing(null); onChanged(); }} />}
      </Modal>
    </>
  );
}

/** An ISO time as the value of a datetime-local input, in the browser's time zone. */
function localInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function StartTime({ board, klass, act, busy }: { board: ExamBoard; klass: ExamClass; act: Act; busy: boolean }) {
  const [value, setValue] = useState(localInput(klass.starts_at));
  const [editing, setEditing] = useState(false);
  const ended = klass.rooms.some((r) => r.status === "ended");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (await act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/start`, {
      method: "PUT", json: { starts_at: value ? new Date(value).toISOString() : null },
    }))) setEditing(false);
  }
  async function reset() {
    const ok = await askConfirm({
      title: "รีเซ็ตการสอบนี้?", target: `${EXAM_LABEL[board.kind]} · ห้อง ${klass.cohort}`, tone: "warn", icon: RotateCcw, confirmLabel: "รีเซ็ต",
      note: "ล้างเวลาเริ่มและเวลาจบของทั้ง 2 ห้อง แล้วตั้งเวลาใหม่ได้ · ผู้คุมสอบ นักศึกษา คู่ และคะแนนยังอยู่ครบ",
    });
    if (ok) act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/reset`, { method: "POST" }));
  }

  return (
    <div className="exam-setup-row">
      <CalendarClock size={22} aria-hidden />
      <div><small>เวลาเริ่มสอบ (ทั้ง 2 ห้อง)</small><strong>{klass.starts_at ? thaiDate(klass.starts_at) : "ยังไม่ได้ตั้ง"}</strong></div>
      {ended ? <button type="button" className="secondary" disabled={busy} onClick={reset}>รีเซ็ตเริ่มใหม่</button>
        : editing ? (
          <form onSubmit={save}>
            <input type="datetime-local" value={value} aria-label="วันและเวลาเริ่มสอบ" autoFocus onChange={(e) => setValue(e.target.value)} />
            <button type="submit" disabled={busy || value === localInput(klass.starts_at)}>บันทึก</button>
            <button type="button" className="secondary" onClick={() => { setValue(localInput(klass.starts_at)); setEditing(false); }}>ยกเลิก</button>
          </form>
        ) : <button type="button" className="secondary" onClick={() => setEditing(true)}>{klass.starts_at ? "เปลี่ยนเวลา" : "ตั้งเวลา"}</button>}
    </div>
  );
}

/** Students see the subject and topic form only after the instructor opens it here. */
function Entries({ board, klass, students, act, busy }: { board: ExamBoard; klass: ExamClass; students: ExamStudent[]; act: Act; busy: boolean }) {
  const open = !!klass.entries_open_at;
  const sent = students.filter((s) => s.topic).length;
  const weekBefore = klass.starts_at && new Date(new Date(klass.starts_at).getTime() - 7 * 86400000).toLocaleDateString("th-TH", { dateStyle: "medium" });

  async function set(next: boolean) {
    if (!next && !(await askConfirm({
      title: "ปิดการกรอก?", tone: "warn", confirmLabel: "ปิดการกรอก", note: "นักศึกษาจะกรอก แก้ไข หรือลบไม่ได้ · ที่ส่งมาแล้วยังอยู่ และเปิดใหม่ได้",
    }))) return;
    act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/entries`, { method: "PUT", json: { open: next } }));
  }

  return (
    <div className="exam-setup-row">
      <NotebookPen size={22} aria-hidden />
      <div>
        <small>วิชาและเรื่องที่จะสอน</small>
        <strong>{open || sent > 0 ? `ส่งแล้ว ${sent} จาก ${students.length} คน` : `ยังไม่เปิดให้กรอก · ควรเปิด${weekBefore ? ` ${weekBefore}` : "ก่อนสอบ 1 สัปดาห์"}`}</strong>
      </div>
      <button type="button" className={open ? "secondary" : ""} disabled={busy} onClick={() => set(!open)}>{open ? "ปิดการกรอก" : "เปิดให้นักศึกษากรอก"}</button>
    </div>
  );
}

/** Students in the order they are shown: partners next to each other, then by roster. */
const byPair = (a: ExamStudent, b: ExamStudent) => (a.final_team ?? 999) - (b.final_team ?? 999) || a.seq - b.seq;
const names = (room: ExamRoom) => room.committee.map((p) => p.full_name).join(", ");

function RoomCard({ board, room, act, busy, onEdit }: { board: ExamBoard; room: ExamRoom; act: Act; busy: boolean; onEdit: () => void }) {
  const user = useUser();
  const final = board.kind === "final";
  const students = final ? [...room.students].sort(byPair) : room.students;
  // a practice group changed after the rooms were set
  const clash = final ? [] : room.committee.filter((p) => room.students.some((s) => s.advisor?.id === p.id));

  async function end() {
    const waiting = room.students.filter((s) => s.submitted_count - s.former_count < s.committee_count).length;
    const ok = await askConfirm({
      title: "จบการสอบห้องนี้?", target: `ห้องสอบ ${room.number}${room.place ? ` · ${room.place}` : ""}`, tone: "primary", confirmLabel: "จบการสอบ",
      note: <>อีกห้องยังสอบต่อได้{waiting > 0 && ` · ยังมีนักศึกษา ${waiting} คนที่ผู้คุมสอบส่งผลไม่ครบ ส่งต่อหลังจบได้`}</>,
    });
    if (ok) act(() => api(`/exam-rooms/${room.id}/end`, { method: "POST" }));
  }

  return (
    <article className="exam-room">
      <header>
        <h3>ห้องสอบ {room.number}{room.place && <span>{room.place}</span>}</h3>
        {room.status !== "unset" && <b className={`exam-badge is-${room.status}`}>{ROOM_STATUS_LABEL[room.status]}</b>}
        <button type="button" className="exam-room-edit" aria-label={`แก้ไขห้องสอบ ${room.number}`} title="แก้ไขห้องและผู้คุมสอบ" onClick={onEdit}><Pencil size={17} aria-hidden /></button>
      </header>
      <p className="exam-room-people"><small>ผู้คุมสอบ</small>{names(room) || <button type="button" className="exam-link" onClick={onEdit}>เลือกผู้คุมสอบ</button>}</p>
      {clash.length > 0 && <p className="exam-hint">{clash.map((p) => p.full_name).join(", ")} เป็นที่ปรึกษาของนักศึกษาในห้องนี้ ควรเปลี่ยนผู้คุมสอบหรือย้ายนักศึกษา</p>}
      <ul>
        {students.length === 0 && <li className="is-empty">ยังไม่มีนักศึกษา</li>}
        {students.map((s, n) => (
          <li key={s.enrollment_id} className={final && s.final_team && students[n - 1]?.final_team === s.final_team ? "is-partner" : ""}>
            {final && <i>{s.final_team && students[n - 1]?.final_team !== s.final_team ? `คู่ ${s.final_team}` : ""}</i>}
            <span><strong>{s.full_name}</strong><small>{s.topic ? `${s.subject} · ${s.topic}` : "ยังไม่ส่งเรื่องที่จะสอน"}</small></span>
            {s.can_evaluate && user.role === "instructor" ? (
              <Link className={s.my_status === "submitted" ? "eval-link is-done" : "eval-link"} href={`/instructor/exams/${board.kind}/${s.enrollment_id}`}>
                {s.my_status ? `${EVAL_STATUS_LABEL[s.my_status]} · ${score(s.my_total)}` : "ให้คะแนน"}
              </Link>
            ) : <small className="exam-sent" title={s.former_count ? `มีผลจากผู้คุมสอบเดิมอีก ${s.former_count} คน` : undefined}>
              {s.committee_count > 0 && `ส่งผล ${s.submitted_count - s.former_count}/${s.committee_count}`}
            </small>}
          </li>
        ))}
      </ul>
      {room.status === "running" && <footer><button type="button" disabled={busy} onClick={end}>จบการสอบ</button></footer>}
      {room.status === "ended" && <footer><small>จบเมื่อ {room.ended_at && thaiDate(room.ended_at)}</small><button type="button" className="secondary" disabled={busy} onClick={() => act(() => api(`/exam-rooms/${room.id}/resume`, { method: "POST" }))}>เปิดการสอบต่อ</button></footer>}
    </article>
  );
}

/** Place and supervisors of a room. */
function RoomForm({ board, klass, room, onDone }: { board: ExamBoard; klass: ExamClass; room: ExamRoom; onDone: () => void }) {
  const [place, setPlace] = useState(room.place ?? "");
  const [picked, setPicked] = useState(room.committee.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const other = klass.rooms.find((r) => r.id !== room.id);

  const whyNot = (id: string) => other?.committee.some((p) => p.id === id) ? "คุมอีกห้องอยู่"
    : board.kind === "midterm" && room.students.some((s) => s.advisor?.id === id) ? "เป็นที่ปรึกษาของนักศึกษาห้องนี้" : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/exam-rooms/${room.id}/committee`, { method: "PUT", json: { instructor_ids: picked } });
      await api(`/exam-rooms/${room.id}`, { method: "PATCH", json: { place } });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      setBusy(false);
    }
  }

  return (
    <form className="exam-room-form" onSubmit={save}>
      <label>สถานที่สอบ<input value={place} maxLength={80} placeholder="เช่น 52-205" onChange={(e) => setPlace(e.target.value)} /></label>
      <fieldset>
        <legend>ผู้คุมสอบ</legend>
        {board.instructors.map((p) => {
          const why = whyNot(p.id);
          const on = picked.includes(p.id);
          return (
            <label key={p.id} className={why && !on ? "is-off" : ""}>
              <input type="checkbox" checked={on} disabled={busy || (!!why && !on)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
              <span>{p.full_name}{why && <small>{why}</small>}</span>
            </label>
          );
        })}
      </fieldset>
      {error && <p className="login-error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
    </form>
  );
}

/** Who sits in which room, as a table with a column per room; a pair moves together in the final. */
function Seats({ board, klass, students, act, busy, onEdit }: {
  board: ExamBoard; klass: ExamClass; students: ExamStudent[]; act: Act; busy: boolean; onEdit: (room: string) => void;
}) {
  const final = board.kind === "final";
  const units = new Map<string, ExamStudent[]>();
  for (const s of final ? [...students].sort(byPair) : students) {
    const key = final && s.final_team ? `pair-${s.final_team}` : s.enrollment_id;
    units.set(key, [...(units.get(key) ?? []), s]);
  }
  const roomOf = new Map(klass.rooms.flatMap((r) => r.students.map((s) => [s.enrollment_id, r.id])));

  return (
    <section className="exam-seats">
      <div className="exam-seats-top">
        <p>{final ? "เลือกว่าจะให้นักศึกษาสอบห้องเดียวกับอาจารย์ท่านใด คู่เดียวกันย้ายไปด้วยกัน" : "กลางภาค อาจารย์ที่ปรึกษาคุมสอบนักศึกษาของตัวเองไม่ได้"}</p>
        {klass.unseated.length > 0 && <button type="button" disabled={busy} onClick={() => act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/split`, { method: "POST" }))}>แบ่ง {klass.unseated.length} คนที่เหลือให้อัตโนมัติ</button>}
      </div>
      <div className="exam-seats-head">
        <span>นักศึกษา</span>
        {klass.rooms.map((r) => (
          <button key={r.id} type="button" onClick={() => onEdit(r.id)} title="แก้ไขห้องและผู้คุมสอบ">
            <strong>ห้องสอบ {r.number} <em>{r.students.length} คน</em></strong><small>{names(r) || "ยังไม่มีผู้คุมสอบ"}</small>
          </button>
        ))}
      </div>
      {[...units].map(([key, unit]) => {
        const label = unit.map((s) => s.full_name).join(" + ");
        return (
          <div key={key} className="exam-seats-row" role="radiogroup" aria-label={`ห้องสอบของ ${label}`}>
            <span><strong>{label}</strong><small>{final && (unit[0].final_team ? `คู่ ${unit[0].final_team} · ` : "ยังไม่มีคู่ · ")}{unit[0].advisor ? `ที่ปรึกษา ${unit[0].advisor.full_name}` : "ยังไม่มีที่ปรึกษา"}</small></span>
            {klass.rooms.map((r) => {
              const on = roomOf.get(unit[0].enrollment_id) === r.id;
              const own = !final && r.committee.some((p) => p.id === unit[0].advisor?.id);
              return (
                <button key={r.id} type="button" role="radio" aria-checked={on} aria-label={`ห้องสอบ ${r.number}`} disabled={busy || (own && !on)}
                  title={own ? "ผู้คุมห้องนี้เป็นที่ปรึกษาของนักศึกษา" : undefined}
                  onClick={() => { if (!on) act(() => api(`/exams/${board.kind}/seats/${unit[0].enrollment_id}`, { method: "PUT", json: { room_id: r.id } })); }}><i /></button>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

const MODES: { mode: PairMode; label: string }[] = [
  { mode: "instructor", label: "อาจารย์จับให้" },
  { mode: "student", label: "นักศึกษาจับเอง" },
];

function Pairs({ mode, courseId, cohortId, students, act, busy }: {
  mode: PairMode; courseId: string; cohortId: string; students: ExamStudent[]; act: Act; busy: boolean;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const teams = new Map<number, ExamStudent[]>();
  for (const s of students) if (s.final_team) teams.set(s.final_team, [...(teams.get(s.final_team) ?? []), s]);
  const pairs = [...teams].sort(([a], [b]) => a - b);
  const free = students.filter((s) => !s.final_team);
  // three together only when the class cannot be split into twos
  const most = students.length % 2 ? 3 : 2;
  const chosen = picked.filter((id) => free.some((s) => s.enrollment_id === id));

  function toggle(id: string) {
    setPicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-most));
  }
  async function undo(team: number, members: ExamStudent[]) {
    const ok = await askConfirm({
      title: "ยกเลิกคู่นี้?", target: `คู่ที่ ${team}: ${members.map((s) => s.full_name).join(" + ")}`,
      note: "คะแนนที่ให้ไว้แล้วไม่หาย", tone: "warn", confirmLabel: "ยกเลิกคู่", cancelLabel: "ไม่ยกเลิก",
    });
    if (ok) act(() => api(`/cohorts/${cohortId}/pairs/${team}`, { method: "DELETE" }));
  }

  return (
    <section className="exam-pairs">
      <header>
        <div>
          <h3>จับคู่แล้ว {pairs.length} คู่{free.length > 0 && ` · เหลือ ${free.length} คน`}</h3>
          <p>{mode === "instructor" ? "กดเลือก 2 คนแล้วกดจับคู่" : "นักศึกษาส่งคำขอถึงกันเองที่เมนู “การสอบ” อาจารย์แก้คู่ได้"}{free.length > 0 && most === 3 && " · ห้องนี้เป็นเลขคี่ เลือก 3 คนได้"}</p>
        </div>
        <div className="wheel-switch" role="group" aria-label="วิธีจับคู่ของปีนี้">
          {MODES.map((m) => (
            <button key={m.mode} type="button" aria-pressed={mode === m.mode} className={mode === m.mode ? "is-on" : ""} disabled={busy}
              onClick={() => { if (mode !== m.mode) act(() => api(`/courses/${courseId}/pair-mode`, { method: "PUT", json: { mode: m.mode } })); }}>{m.label}</button>
          ))}
        </div>
      </header>
      {pairs.length > 0 && (
        <ul className="pair-list">
          {pairs.map(([team, members]) => (
            <li key={team} className={members.length === 1 ? "is-alone" : ""}>
              <b>คู่ที่ {team}</b>
              <span>{members.map((s) => s.full_name).join(" + ")}{members.length === 1 && " (ไม่มีคู่แล้ว)"}</span>
              <button type="button" aria-label={`ยกเลิกคู่ที่ ${team}`} title="ยกเลิกคู่" disabled={busy} onClick={() => undo(team, members)}><X size={16} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <>
          <div className="pair-pool">
            {free.map((s) => (
              <button key={s.enrollment_id} type="button" aria-pressed={chosen.includes(s.enrollment_id)} onClick={() => toggle(s.enrollment_id)}>{s.full_name}</button>
            ))}
          </div>
          <button type="button" disabled={busy || chosen.length < 2}
            onClick={async () => { if (await act(() => api(`/cohorts/${cohortId}/pairs`, { method: "POST", json: { enrollment_ids: chosen } }))) setPicked([]); }}>จับคู่</button>
        </>
      )}
    </section>
  );
}
