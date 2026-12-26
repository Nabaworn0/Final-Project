"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeftRight, CalendarClock, ChartNoAxesColumn, ChevronDown, CircleAlert, Disc3, Megaphone, NotebookPen, Pencil, Play, Plus, RotateCcw, Trash2, Users, X } from "lucide-react";
import type { ChosenRoom } from "@/components/chosen-room";
import { sameRoom } from "@/components/cohort-bar";
import { askConfirm } from "@/components/confirm-dialog";
import { Modal } from "@/components/modal";
import { OrderWheel } from "@/components/order-wheel";
import { useUser } from "@/components/session";
import {
  api, EVAL_STATUS_LABEL, ROOM_STATUS_LABEL, score, thaiDate,
  type ExamBoard, type ExamClass, type ExamKind, type ExamRoom, type ExamStudent, type PairMode, type ScorePairs,
} from "@/lib/api";

type Act = (run: () => Promise<unknown>) => Promise<boolean>;
type Tab = "seats" | "pairs";
const REFRESH_MS = 10_000;

/** The chosen classroom in one exam: arranged in the จัดกลุ่ม menu, held and scored in the exam menus. */
export function ExamOfRoom({ room: { courseId, name }, kind, arrange = false }: { room: ChosenRoom; kind: ExamKind; arrange?: boolean }) {
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<ExamBoard>(`/courses/${courseId}/exams/${kind}`).then(setBoard).catch((e) => setError(e.message));
  }, [courseId, kind]);
  useEffect(() => { load(); }, [load]);
  // keep up with the other groups: whether they have started, ended or sent results
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") api<ExamBoard>(`/courses/${courseId}/exams/${kind}`).then(setBoard).catch(() => {});
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [courseId, kind]);

  const klass = board?.classes.find((c) => sameRoom(c.cohort, name));
  if (error) return <div className="login-error" role="alert">{error}</div>;
  if (!board) return <p className="muted">กำลังโหลด…</p>;
  if (!klass) return <div className="login-error" role="alert">ไม่พบห้อง {name} ในการสอบนี้</div>;
  return <ExamClassView board={board} klass={klass} arrange={arrange} onChanged={load} />;
}

/** One class in one exam. In the exam menu: one exam group at a time, to run its exam and give scores. Everything
 * about who sits where, with whom and in which room is arranged in the จัดกลุ่ม menu only. */
function ExamClassView({ board, klass, arrange, onChanged }: { board: ExamBoard; klass: ExamClass; arrange: boolean; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]); // placed just now, so shown last in their group
  const groupId = useSearchParams().get("group");
  const router = useRouter();
  const pathname = usePathname();
  const user = useUser();
  const final = board.kind === "final";
  const everyone = [...klass.rooms.flatMap((r) => r.students), ...klass.unseated].sort((a, b) => a.seq - b.seq);
  const unpaired = everyone.filter((s) => !s.final_team).length;
  const [tab, setTab] = useState<Tab>(final && unpaired > 0 ? "pairs" : "seats"); // pairs first: a pair sits in one group
  const tabs: { id: Tab; label: string; left: number }[] = [
    { id: "pairs", label: "1. จับคู่", left: unpaired },
    { id: "seats", label: "2. กลุ่มสอบ", left: klass.unseated.length },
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

  async function move(s: ExamStudent, roomId: string | null) {
    // the pair moves together, so its other members' results count too
    const moved = final && s.final_team ? everyone.filter((m) => m.final_team === s.final_team) : [s];
    const scored = moved.filter((m) => m.submitted_count > m.former_count);
    if (scored.length > 0 && !(await askConfirm({
      title: roomId ? "ย้ายนักศึกษาที่มีผลแล้ว?" : "นำนักศึกษาที่มีผลแล้วออก?", target: scored.map((m) => m.full_name).join(", "), tone: "warn", confirmLabel: roomId ? "ย้าย" : "นำออก",
      note: "ผลที่ผู้คุมสอบกลุ่มเดิมส่งไว้ไม่หาย แต่ผู้คุมสอบกลุ่มใหม่ต้องให้คะแนนเพิ่ม",
    }))) return false;
    const ids = moved.map((m) => m.enrollment_id);
    const ok = await act(() => api(`/exams/${board.kind}/seats/${s.enrollment_id}`, { method: "PUT", json: { room_id: roomId } }));
    if (ok) setAdded((l) => [...l.filter((id) => !ids.includes(id)), ...(roomId ? ids : [])]);
    return ok;
  }

  async function removeRoom(room: ExamRoom) {
    const students = room.students;
    const label = `กลุ่มสอบ ${room.number}`;
    if (room.status !== "waiting" || klass.rooms.length === 1) {
      await askConfirm({ title: "ลบกลุ่มนี้ไม่ได้", target: label, blocked: true, note: room.status !== "waiting" ? "กลุ่มนี้เริ่มสอบแล้ว ให้ผู้คุมสอบกดรีเซ็ตก่อน" : "ต้องมีกลุ่มสอบอย่างน้อย 1 กลุ่ม" });
      return;
    }
    if (await askConfirm({
      title: "ลบกลุ่มสอบนี้?", target: label,
      note: students.length ? `นักศึกษา ${students.length} คนจะกลับไปยังไม่มีกลุ่มสอบ · คะแนนที่ให้ไว้แล้วไม่หาย` : "ยังไม่มีนักศึกษาในกลุ่มนี้",
    })) act(() => api(`/exam-rooms/${room.id}`, { method: "DELETE" }));
  }

  if (everyone.length === 0) return <p className="exam-hint">ห้องนี้ยังไม่มีนักศึกษา นำเข้ารายชื่อก่อนที่เมนู <Link href="/instructor/courses">รายชื่อ</Link></p>;
  const room = klass.rooms.find((r) => r.id === editing);
  const drawing = klass.rooms.find((r) => r.id === ordering);
  // the group asked for, else the one this instructor supervises
  const shown = klass.rooms.find((r) => r.id === groupId) ?? klass.rooms.find((r) => r.i_am_committee) ?? klass.rooms[0];
  const card = (r: ExamRoom) => (
    <RoomCard key={r.id} kind={board.kind} room={r} act={act} busy={busy} onEdit={() => setEditing(r.id)} onOrder={() => setOrdering(r.id)}
      added={added} onTakeOut={(s) => move(s, null)} onDelete={() => removeRoom(r)} />
  );

  return (
    <>
      {error && <div className="login-error" role="alert">{error}</div>}
      {!arrange && (
        <>
          <Setup board={board} klass={klass} students={everyone} act={act} busy={busy} />
          {klass.unseated.length > 0 && (
            <p className="exam-hint">นักศึกษา {klass.unseated.length} คนยังไม่มีกลุ่มสอบ <Link href={`/instructor/students?kind=${board.kind}`}>ไปที่จัดกลุ่ม</Link></p>
          )}
          <div className="exam-switch" role="group" aria-label="เลือกกลุ่มสอบ">
            {klass.rooms.map((r) => (
              <button key={r.id} type="button" aria-pressed={r.id === shown.id} onClick={() => router.replace(`${pathname}?group=${r.id}`, { scroll: false })}>
                <strong>กลุ่มสอบ {r.number}</strong><span>{r.students.length} คน{r.status !== "waiting" && ` · ${ROOM_STATUS_LABEL[r.status]}`}</span>
              </button>
            ))}
          </div>
          <section className="exam-run" aria-label={`กลุ่มสอบ ${shown.number}`}>
            <Run key={shown.id} kind={board.kind} room={shown} mine={shown.i_am_committee || user.role === "admin"} act={act} busy={busy} />
            <Roster kind={board.kind} room={shown} />
          </section>
        </>
      )}
      {arrange && final && (
        <div className="exam-tabs" role="group" aria-label="ส่วนของการจัดกลุ่มปลายภาค">
          {tabs.map((t) => (
            <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}{!!t.left && <span title={`เหลือ ${t.left} คน`}>{t.left}</span>}
            </button>
          ))}
        </div>
      )}
      {arrange && tab === "seats" && (
        <div className="exam-arrange">
          <Students board={board} klass={klass} students={everyone} move={move} busy={busy} />
          <section className="exam-rooms" aria-label="กลุ่มสอบ">
            {klass.rooms.map(card)}
            <button type="button" className="exam-add-group" disabled={busy} onClick={() => act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/rooms`, { method: "POST" }))}><Plus size={18} aria-hidden /> เพิ่มกลุ่มสอบ</button>
          </section>
        </div>
      )}
      {arrange && tab === "pairs" && <Pairs mode={board.pair_mode} courseId={board.course_id} cohortId={klass.cohort_id} students={everyone} act={act} busy={busy} />}
      <Modal open={!!room} onClose={() => setEditing(null)} title={room ? `ผู้คุมสอบกลุ่ม ${room.number}` : ""}>
        {room && <RoomForm board={board} klass={klass} room={room} onDone={() => { setEditing(null); onChanged(); }} />}
      </Modal>
      <Modal open={!!drawing} onClose={() => setOrdering(null)} title={drawing ? `จัดลำดับสอบ กลุ่ม ${drawing.number}` : ""} wide>
        {drawing && <OrderWheel kind={board.kind} room={drawing} onChange={onChanged} />}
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

/** What is set for the whole class before the exam, folded away: it is not needed while the exam runs. */
function Setup({ board, klass, students, act, busy }: { board: ExamBoard; klass: ExamClass; students: ExamStudent[]; act: Act; busy: boolean }) {
  const sent = students.filter((s) => s.topic).length;
  return (
    <details className="exam-setup">
      <summary>
        <CalendarClock size={20} aria-hidden />
        <span>{klass.starts_at ? `นัดสอบ ${thaiDate(klass.starts_at)}` : "ยังไม่ได้นัดเวลาสอบ"} · {klass.entries_open_at || sent > 0 ? `ส่งเรื่องที่จะสอนแล้ว ${sent}/${students.length} คน` : "ยังไม่เปิดให้กรอกเรื่องที่จะสอน"}</span>
        <b>ตั้งค่า <ChevronDown size={18} aria-hidden /></b>
      </summary>
      <StartTime key={klass.starts_at ?? ""} board={board} klass={klass} act={act} busy={busy} />
      <Entries board={board} klass={klass} students={students} act={act} busy={busy} />
    </details>
  );
}

function StartTime({ board, klass, act, busy }: { board: ExamBoard; klass: ExamClass; act: Act; busy: boolean }) {
  const [value, setValue] = useState(localInput(klass.starts_at));
  const [editing, setEditing] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (await act(() => api(`/cohorts/${klass.cohort_id}/exams/${board.kind}/start`, {
      method: "PUT", json: { starts_at: value ? new Date(value).toISOString() : null },
    }))) setEditing(false);
  }
  return (
    <div className="exam-setup-row">
      <CalendarClock size={22} aria-hidden />
      <div><small>วันและเวลานัดสอบ (ทุกกลุ่ม)</small><strong>{klass.starts_at ? thaiDate(klass.starts_at) : "ยังไม่ได้ตั้ง"}</strong></div>
      {editing ? (
          <form onSubmit={save}>
            <input type="datetime-local" value={value} aria-label="วันและเวลานัดสอบ" autoFocus onChange={(e) => setValue(e.target.value)} />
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

const names = (room: ExamRoom) => room.committee.map((p) => p.full_name).join(", ");

/** One exam group while arranging: its room, its supervisors, its students and their order. */
function RoomCard({ kind, room, act, busy, onEdit, onOrder, added, onTakeOut, onDelete }: {
  kind: ExamKind; room: ExamRoom; act: Act; busy: boolean; onEdit: () => void; onOrder: () => void;
  added: string[]; onTakeOut: (s: ExamStudent) => void; onDelete: () => void;
}) {
  const students = room.students;
  const ordered = students.filter((s) => s.order !== null).length;

  return (
    <article className="exam-room">
      <header>
        <h3>กลุ่มสอบ {room.number}<span>{students.length} คน</span></h3>
        {room.status !== "waiting" && <b className={`exam-badge is-${room.status}`}>{ROOM_STATUS_LABEL[room.status]}</b>}
        <button type="button" className="exam-icon is-delete" aria-label={`ลบกลุ่มสอบ ${room.number}`} title="ลบกลุ่มสอบ" disabled={busy} onClick={onDelete}><Trash2 size={17} aria-hidden /></button>
        <dl>
          <dt>ห้องสอบ</dt>
          <dd><Place room={room} act={act} busy={busy} /></dd>
          <dt>ผู้คุมสอบ</dt>
          <dd>
            {names(room) ? <><span>{names(room)}</span><button type="button" className="exam-icon" aria-label={`แก้ไขผู้คุมสอบกลุ่ม ${room.number}`} title="แก้ไขผู้คุมสอบ" onClick={onEdit}><Pencil size={16} aria-hidden /></button></>
              : <button type="button" className="exam-missing" onClick={onEdit}><CircleAlert size={18} aria-hidden /> เลือกผู้คุมสอบ</button>}
          </dd>
        </dl>
      </header>
      {students.length > 0 && (
        <div className="exam-order">
          <span>{ordered === 0 ? "ยังไม่ได้จัดลำดับสอบ" : ordered < students.length ? `จัดลำดับแล้ว ${ordered} จาก ${students.length} คน` : "จัดลำดับสอบครบแล้ว"}</span>
          {room.status === "waiting" && <button type="button" disabled={busy} onClick={onOrder}><Disc3 size={18} aria-hidden /> วงล้อจัดลำดับ</button>}
        </div>
      )}
      {students.length > 0 && (
        <ol className={ordered ? "exam-names is-ordered" : "exam-names"} aria-label={`นักศึกษากลุ่มสอบ ${room.number}`}>
          {inOrder(kind, students, added).map((s) => (
            <li key={s.enrollment_id} className={added.includes(s.enrollment_id) ? "is-new" : ""}>
              {ordered > 0 && <b>{s.order ?? "–"}</b>}
              <span>{s.full_name}</span>
              {kind === "final" && <small>{s.final_team ? `คู่ ${s.final_team}` : "ยังไม่มีคู่"}</small>}
              <button type="button" className="exam-icon is-delete" aria-label={`นำ ${s.full_name} ออกจากกลุ่มสอบ`} title="นำออกจากกลุ่มสอบ" disabled={busy} onClick={() => onTakeOut(s)}><X size={17} aria-hidden /></button>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

/** Whose turn it is. A supervisor calls the next; the students of the group see it on their home page. */
function Queue({ room, mine, act, busy, onEnd }: { room: ExamRoom; mine: boolean; act: Act; busy: boolean; onEnd: () => void }) {
  const places = [...new Set(room.students.map((s) => s.order).filter((o) => o !== null))].sort((a, b) => a - b);
  const at = (order?: number) => room.students.filter((s) => s.order === order);
  const text = (students: ExamStudent[]) => students.map((s) => s.full_name).join(" + ");
  const now = room.now_order ?? undefined;
  const nextPlace = places.find((o) => o > (now ?? 0));
  // someone who joined during the exam has no place until called
  const next = nextPlace !== undefined ? at(nextPlace) : room.students.filter((s) => s.order === null).slice(0, 1);
  const back = places.filter((o) => o < (now ?? 0)).at(-1);
  const call = (enrollment_id: string | null) => act(() => api(`/exam-rooms/${room.id}/call`, { method: "PUT", json: { enrollment_id } }));

  return (
    <div className="exam-now is-running">
      <div aria-live="polite">
        <small>{now ? `กำลังสอบ คิวที่ ${now} จาก ${places.length}` : "เริ่มสอบแล้ว ยังไม่ได้เรียกคิว"}</small>
        {now && <strong>{text(at(now))}</strong>}
        <span>{next.length > 0 ? `ถัดไป: ${text(next)}` : "ครบทุกคิวแล้ว"}</span>
      </div>
      {mine && now && <button type="button" className="secondary" disabled={busy} onClick={() => call(back === undefined ? null : at(back)[0].enrollment_id)}>ย้อนคิว</button>}
      {mine && (next.length > 0 ? <button type="button" disabled={busy} onClick={() => call(next[0].enrollment_id)}><Megaphone size={18} aria-hidden /> {now ? "เรียกคิวถัดไป" : "เรียกคิวแรก"}</button>
        : <button type="button" disabled={busy} onClick={onEnd}>จบการสอบ</button>)}
    </div>
  );
}

/** In the order they teach; before that is drawn, in the order of the class list, pairs together in the final, and those placed just now last. */
function inOrder(kind: ExamKind, students: ExamStudent[], added: string[] = []) {
  const place = (s: ExamStudent) => added.indexOf(s.enrollment_id); // -1: was there already
  const pair = (s: ExamStudent) => (kind === "final" ? s.final_team ?? 9999 : 0);
  const order = (s: ExamStudent) => s.order ?? 9999;
  return [...students].sort((a, b) => order(a) - order(b) || place(a) - place(b) || pair(a) - pair(b) || a.seq - b.seq);
}

/** The students of an opened exam group, pairs together, each with the way into their scoring form. */
function Roster({ kind, room }: { kind: ExamKind; room: ExamRoom }) {
  const user = useUser();
  const students = inOrder(kind, room.students);
  const ordered = students.some((s) => s.order !== null);
  if (students.length === 0) return <p className="exam-hint">กลุ่มนี้ยังไม่มีนักศึกษา <Link href={`/instructor/students?kind=${kind}`}>ไปที่จัดกลุ่ม</Link></p>;
  return (
    <div className="exam-roster">
      <ol className={ordered ? "is-ordered" : ""}>
        {students.map((s) => (
          <li key={s.enrollment_id} className={room.status === "running" && s.order !== null && s.order === room.now_order ? "is-now" : ""}>
            {ordered && <b title="ลำดับสอบ">{s.order ?? "–"}</b>}
            <div>
              <strong>{s.full_name}</strong>
              <small>{[s.student_number ?? "—", kind === "final" && (s.final_team ? `คู่ ${s.final_team}` : "ยังไม่มีคู่")].filter(Boolean).join(" · ")}</small>
              {s.topic && <span>{[s.subject, s.topic].filter(Boolean).join(" · ")}</span>}
            </div>
            <small>{s.committee_count > 0 && s.submitted_count > s.former_count && `ส่งผลแล้ว ${s.submitted_count - s.former_count}/${s.committee_count} ท่าน`}</small>
            {s.can_evaluate && user.role === "instructor" && <ScoreLink kind={kind} student={s} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ScoreLink({ kind, student: s }: { kind: ExamKind; student: ExamStudent }) {
  return (
    <Link className={s.my_status === "submitted" ? "eval-link is-done" : "eval-link"} href={`/instructor/exams/${kind}/${s.enrollment_id}`}>
      {s.my_status ? `${EVAL_STATUS_LABEL[s.my_status]} · ${score(s.my_total)}` : "ให้คะแนน"}
    </Link>
  );
}

/** The room the group sits in: chosen once it has students, then changed or cleared here. */
function Place({ room, act, busy }: { room: ExamRoom; act: Act; busy: boolean }) {
  const [value, setValue] = useState<string | null>(null);
  const save = (place: string) => act(() => api(`/exam-rooms/${room.id}`, { method: "PATCH", json: { place } }));

  if (value !== null) return (
    <form onSubmit={async (e) => { e.preventDefault(); if (await save(value)) setValue(null); }}>
      <input value={value} maxLength={80} placeholder="เช่น 52-205" aria-label={`ห้องสอบของกลุ่ม ${room.number}`} autoFocus onChange={(e) => setValue(e.target.value)} />
      <button type="submit" disabled={busy || !value.trim()}>บันทึก</button>
      <button type="button" className="secondary" onClick={() => setValue(null)}>ยกเลิก</button>
    </form>
  );
  if (room.place) return (
    <>
      <span>{room.place}</span>
      <button type="button" className="exam-icon" aria-label={`แก้ไขห้องสอบของกลุ่ม ${room.number}`} title="แก้ไขห้องสอบ" onClick={() => setValue(room.place)}><Pencil size={16} aria-hidden /></button>
      <button type="button" className="exam-icon is-delete" aria-label={`ลบห้องสอบของกลุ่ม ${room.number}`} title="ลบห้องสอบ" disabled={busy} onClick={async () => {
        if (await askConfirm({ title: "ลบห้องสอบนี้?", target: `${room.place} · กลุ่มสอบ ${room.number}`, note: "นักศึกษายังอยู่ในกลุ่มเดิม เลือกห้องใหม่ได้ภายหลัง" })) save("");
      }}><Trash2 size={16} aria-hidden /></button>
    </>
  );
  return room.students.length > 0 ? <button type="button" className="exam-missing" onClick={() => setValue("")}><CircleAlert size={18} aria-hidden /> เลือกห้องสอบ</button>
    : <span className="is-none">เลือกได้หลังแบ่งนักศึกษาเข้ากลุ่ม</span>;
}

/** The one thing to do next in the group's exam (start, call the next, end), and under it the room, the supervisors
 * and the rarer steps. Any one supervisor does it for the group; everyone else only watches. */
function Run({ kind, room, mine, act, busy }: { kind: ExamKind; room: ExamRoom; mine: boolean; act: Act; busy: boolean }) {
  const target = `กลุ่มสอบ ${room.number}${room.place ? ` · ${room.place}` : ""}`;
  const send = (step: "start" | "end" | "resume" | "reset") => act(() => api(`/exam-rooms/${room.id}/${step}`, { method: "POST" }));

  // the button is always there; whoever cannot start is told why
  const blocked = room.committee.length === 0 ? "ยังไม่ได้เลือกผู้คุมสอบ เลือกได้ที่เมนูจัดกลุ่ม"
    : room.students.length === 0 ? "ยังไม่มีนักศึกษาในกลุ่มนี้ เพิ่มได้ที่เมนูจัดกลุ่ม"
    : !mine ? `ผู้ที่กดเริ่มได้คือผู้คุมสอบของกลุ่มนี้: ${names(room)}` : "";

  const moreToCall = room.students.some((s) => s.order === null || s.order > (room.now_order ?? 0)); // else "end" is the main button
  const undrawn = room.students.filter((s) => s.order === null).length;

  async function start() {
    if (blocked) {
      await askConfirm({ title: "ยังเริ่มสอบไม่ได้", target, blocked: true, note: blocked });
      return;
    }
    if (await askConfirm({
      title: room.place ? "เริ่มสอบกลุ่มนี้?" : "ยังไม่ได้เลือกห้องสอบ เริ่มเลยไหม?", target, tone: "primary", icon: Play, confirmLabel: "เริ่มสอบ",
      note: [
        room.committee.length > 1 && "กดคนเดียวแทนผู้คุมสอบทุกท่านในกลุ่ม", "กลุ่มอื่นเริ่มแยกกัน",
        undrawn > 0 && `ยังไม่ได้จัดลำดับ ${undrawn} คน ระบบจะต่อท้ายคิวตามรายชื่อ`,
      ].filter(Boolean).join(" · "),
    })) send("start");
  }
  async function end() {
    const waiting = room.students.filter((s) => s.submitted_count - s.former_count < s.committee_count).length;
    if (await askConfirm({
      title: "จบการสอบกลุ่มนี้?", target, tone: "primary", confirmLabel: "จบการสอบ",
      note: `กลุ่มอื่นยังสอบต่อได้${waiting > 0 ? ` · ยังมีนักศึกษา ${waiting} คนที่ผู้คุมสอบส่งผลไม่ครบ ส่งต่อหลังจบได้` : ""}`,
    })) send("end");
  }
  async function reset() {
    if (await askConfirm({
      title: "รีเซ็ตการสอบกลุ่มนี้?", target, tone: "warn", icon: RotateCcw, confirmLabel: "รีเซ็ต",
      note: "กลับไปเป็นยังไม่เริ่มสอบและเริ่มคิวใหม่ · นักศึกษา ผู้คุมสอบ และคะแนนยังอยู่ครบ",
    })) send("reset");
  }

  return (
    <>
      {room.status === "waiting" && (
        <div className="exam-now">
          <div><strong>ยังไม่เริ่มสอบ</strong></div>
          <button type="button" className={blocked ? "secondary" : ""} disabled={busy} onClick={start}><Play size={18} aria-hidden /> เริ่มสอบ</button>
        </div>
      )}
      {room.status === "running" && <Queue room={room} mine={mine} act={act} busy={busy} onEnd={end} />}
      {room.status === "ended" && (
        <div className="exam-now">
          <div><strong>จบการสอบแล้ว</strong>{room.ended_at && <span>{thaiDate(room.ended_at)} · ให้คะแนนและส่งผลต่อได้</span>}</div>
          {mine && <button type="button" className="secondary" disabled={busy} onClick={() => send("resume")}>เปิดการสอบต่อ</button>}
        </div>
      )}
      <div className="exam-about">
        <p>
          ห้อง {room.place ?? "ยังไม่ได้เลือก"} · ผู้คุมสอบ {names(room) || "ยังไม่ได้เลือก"}
          {room.status === "waiting" && <Link href={`/instructor/students?kind=${kind}`}>แก้ไขที่จัดกลุ่ม</Link>}
        </p>
        {!mine && room.committee.length > 0 && <p>คุณไม่ได้คุมสอบกลุ่มนี้ จึงดูได้อย่างเดียว</p>}
        {mine && room.status !== "waiting" && <button type="button" className="link-button" disabled={busy} onClick={reset}>เริ่มใหม่ตั้งแต่ต้น</button>}
        {mine && room.status === "running" && moreToCall && <button type="button" className="link-button" disabled={busy} onClick={end}>จบการสอบ</button>}
      </div>
    </>
  );
}

/** The students still without an exam group, each with one button per group: a press puts them in it.
 * Typing a name or number finds anyone in the class, those already in a group too, to move them. */
function Students({ board, klass, students, move, busy }: {
  board: ExamBoard; klass: ExamClass; students: ExamStudent[]; move: (s: ExamStudent, roomId: string | null) => Promise<boolean>; busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const roomOf = new Map(klass.rooms.flatMap((r) => r.students.map((s) => [s.enrollment_id, r.id])));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const left = students.filter((s) => !roomOf.has(s.enrollment_id));
  const shown = words.length === 0 ? left
    : students.filter((s) => words.every((w) => `${s.full_name} ${s.student_number ?? ""}`.toLowerCase().includes(w)));

  async function put(s: ExamStudent, roomId: string) {
    if (roomOf.get(s.enrollment_id) === roomId || !(await move(s, roomId)) || !query) return;
    setQuery(""); // ready for the next name
    input.current?.focus();
  }

  return (
    <section className="exam-students" aria-label="นักศึกษา">
      <input ref={input} type="search" value={query} placeholder="ค้นหาชื่อหรือรหัสนักศึกษา" aria-label="ค้นหานักศึกษา" autoComplete="off"
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }} />
      <h3>{words.length > 0 ? "ผลการค้นหา" : "ยังไม่มีกลุ่ม"} <span>{shown.length} คน</span></h3>
      {shown.length === 0 && <p>{words.length > 0 ? "ไม่พบนักศึกษาตามที่พิมพ์" : "จัดครบทุกคนแล้ว"}</p>}
      <ol>
        {shown.map((s, n) => (
          <li key={s.enrollment_id}>
            <b>{n + 1}</b>
            <div>
              <strong>{s.full_name}</strong>
              <small>{[s.student_number ?? "—", board.kind === "final" && (s.final_team ? `คู่ ${s.final_team}` : "ยังไม่มีคู่")].filter(Boolean).join(" · ")}</small>
            </div>
            <div role="group" aria-label={`กลุ่มสอบของ ${s.full_name}`}>
              {klass.rooms.map((r) => (
                <button key={r.id} type="button" aria-pressed={roomOf.get(s.enrollment_id) === r.id} disabled={busy} onClick={() => put(s, r.id)}>กลุ่ม {r.number}</button>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The supervisors of an exam group. */
function RoomForm({ board, klass, room, onDone }: { board: ExamBoard; klass: ExamClass; room: ExamRoom; onDone: () => void }) {
  const [picked, setPicked] = useState(room.committee.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const whyNot = (id: string) => {
    const other = klass.rooms.find((r) => r.id !== room.id && r.committee.some((p) => p.id === id));
    return other ? `คุมสอบกลุ่ม ${other.number} อยู่` : null;
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/exam-rooms/${room.id}/committee`, { method: "PUT", json: { instructor_ids: picked } });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      setBusy(false);
    }
  }

  return (
    <form className="exam-room-form" onSubmit={save}>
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

const MODES: { mode: PairMode; label: string; text: string; icon: typeof Users }[] = [
  { mode: "student", label: "นักศึกษาจับคู่เอง", text: "เปิดให้นักศึกษาส่งคำขอถึงกัน", icon: Users },
  { mode: "instructor", label: "อาจารย์จับให้", text: "เลือกชื่อฝั่งซ้ายกับฝั่งขวา", icon: ArrowLeftRight },
  { mode: "score", label: "จับตามคะแนนกลางภาค", text: "คนคะแนนสูงคู่กับคนคะแนนต่ำ", icon: ChartNoAxesColumn },
];

/** The pairs of the final: made by the students, by the instructor, or from the midterm scores. Pairs already made stay. */
function Pairs({ mode, courseId, cohortId, students, act, busy }: {
  mode: PairMode; courseId: string; cohortId: string; students: ExamStudent[]; act: Act; busy: boolean;
}) {
  const teams = new Map<number, ExamStudent[]>();
  for (const s of students) if (s.final_team) teams.set(s.final_team, [...(teams.get(s.final_team) ?? []), s]);
  const pairs = [...teams].sort(([a], [b]) => a - b);
  const free = students.filter((s) => !s.final_team);

  async function undo(team: number, members: ExamStudent[]) {
    const ok = await askConfirm({
      title: "ยกเลิกคู่นี้?", target: `คู่ที่ ${team}: ${members.map((s) => s.full_name).join(" + ")}`,
      note: "คะแนนที่ให้ไว้แล้วไม่หาย", tone: "warn", confirmLabel: "ยกเลิกคู่", cancelLabel: "ไม่ยกเลิก",
    });
    if (ok) act(() => api(`/cohorts/${cohortId}/pairs/${team}`, { method: "DELETE" }));
  }

  return (
    <>
      <div className="pair-modes" role="group" aria-label="วิธีจับคู่">
        {MODES.map((m) => (
          <button key={m.mode} type="button" aria-pressed={mode === m.mode} disabled={busy}
            onClick={() => { if (mode !== m.mode) act(() => api(`/courses/${courseId}/pair-mode`, { method: "PUT", json: { mode: m.mode } })); }}>
            <m.icon size={24} aria-hidden /><span><strong>{m.label}</strong><small>{m.text}</small></span>
          </button>
        ))}
      </div>
      {free.length > 0 && (
        <section className="exam-pairs">
          {mode === "student" && (
            <>
              <h3>เปิดให้นักศึกษาจับคู่กันเองแล้ว</h3>
              <p>นักศึกษาส่งคำขอถึงกันที่เมนู “การสอบ” เมื่ออีกฝ่ายตอบรับ คู่จะขึ้นด้านล่าง · ยังไม่มีคู่ {free.length} คน</p>
              <ul className="pair-free">{free.map((s) => <li key={s.enrollment_id}>{s.full_name}</li>)}</ul>
            </>
          )}
          {mode === "instructor" && <TwoSides cohortId={cohortId} free={free} odd={students.length % 2 === 1} act={act} busy={busy} />}
          {mode === "score" && <ByScore key={free.map((s) => s.enrollment_id).join()} cohortId={cohortId} act={act} busy={busy} />}
        </section>
      )}
      {pairs.length > 0 && (
        <section className="exam-pairs">
          <h3>จับคู่แล้ว {pairs.length} คู่</h3>
          <ol className="pair-rows">
            {pairs.map(([team, [first, ...rest]]) => (
              <li key={team} className={rest.length ? "" : "is-alone"}>
                <b>{team}</b><span>{first.full_name}</span><ArrowLeftRight size={16} aria-hidden /><span>{rest.map((s) => s.full_name).join(", ") || "ไม่มีคู่แล้ว"}</span>
                <button type="button" aria-label={`ยกเลิกคู่ที่ ${team}`} title="ยกเลิกคู่" disabled={busy} onClick={() => undo(team, [first, ...rest])}><X size={17} aria-hidden /></button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

/** One name from each side makes a pair at once. */
function TwoSides({ cohortId, free, odd, act, busy }: { cohortId: string; free: ExamStudent[]; odd: boolean; act: Act; busy: boolean }) {
  const [picked, setPicked] = useState<(string | null)[]>([null, null]);
  const pair = (ids: string[]) => act(() => api(`/cohorts/${cohortId}/pairs`, { method: "POST", json: { enrollment_ids: ids } }));

  function pick(side: number, id: string) {
    const other = picked[1 - side];
    if (other && free.some((s) => s.enrollment_id === other)) {
      setPicked([null, null]);
      pair(side === 0 ? [id, other] : [other, id]);
    } else setPicked(side === 0 ? [picked[0] === id ? null : id, null] : [null, picked[1] === id ? null : id]);
  }

  if (free.length === 1) return <><h3>เหลือ 1 คน</h3><p>{free[0].full_name}{odd ? " · ห้องนี้เป็นเลขคี่ ยกเลิกคู่หนึ่งก่อน แล้วจับเป็นกลุ่ม 3 คน" : ""}</p></>;
  return (
    <>
      <h3>ยังไม่มีคู่ {free.length} คน</h3>
      <p>กดชื่อฝั่งซ้าย 1 คน แล้วกดชื่อฝั่งขวา 1 คน ระบบจะจับคู่ให้ทันที</p>
      {odd && free.length === 3 && <button type="button" disabled={busy} onClick={() => pair(free.map((s) => s.enrollment_id))}>จับ 3 คนที่เหลือเป็นกลุ่มเดียวกัน</button>}
      <div className="pair-sides">
        {["ฝั่งซ้าย", "ฝั่งขวา"].map((label, side) => (
          <div key={label} role="group" aria-label={label}>
            <h4>{label}</h4>
            {free.filter((s) => s.enrollment_id !== picked[1 - side]).map((s) => (
              <button key={s.enrollment_id} type="button" aria-pressed={picked[side] === s.enrollment_id} disabled={busy} onClick={() => pick(side, s.enrollment_id)}>{s.full_name}</button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** The suggested pairs, to look over before making them. */
function ByScore({ cohortId, act, busy }: { cohortId: string; act: Act; busy: boolean }) {
  const [found, setFound] = useState<ScorePairs | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<ScorePairs>(`/cohorts/${cohortId}/pairs/by-score`).then(setFound).catch((e) => setError(e.message));
  }, [cohortId]);

  if (error) return <p className="login-error" role="alert">{error}</p>;
  if (!found) return <p>กำลังโหลด…</p>;
  const noScore = found.waiting.filter((p) => p.score === null);
  const spare = found.waiting.filter((p) => p.score !== null);
  return (
    <>
      <h3>{found.pairs.length > 0 ? `คู่ที่แนะนำ ${found.pairs.length} คู่` : "ยังจับคู่ตามคะแนนไม่ได้"}</h3>
      <p>{found.pairs.length > 0 ? "ใช้คะแนนเฉลี่ยกลางภาคจากผลที่กรรมการส่งแล้ว ตรวจดูก่อนแล้วกดจับคู่" : "ต้องมีนักศึกษาที่ได้คะแนนกลางภาคแล้วอย่างน้อย 2 คน"}</p>
      {found.pairs.length > 0 && (
        <>
          <ol className="pair-rows is-scored">
            <li aria-hidden><b /><span>คะแนนสูง</span><i /><span>คะแนนต่ำ</span></li>
            {found.pairs.map(([first, ...rest], n) => (
              <li key={first.enrollment_id}>
                <b>{n + 1}</b><span>{first.full_name} <em>{score(first.score)}</em></span><ArrowLeftRight size={16} aria-hidden />
                <span>{rest.map((p) => <span key={p.enrollment_id}>{p.full_name} <em>{score(p.score)}</em></span>)}</span>
              </li>
            ))}
          </ol>
          <button type="button" disabled={busy} onClick={() => act(() => api(`/cohorts/${cohortId}/pairs/by-score`, { method: "POST" }))}>จับคู่ตามนี้ทั้ง {found.pairs.length} คู่</button>
        </>
      )}
      {spare.length > 0 && <p className="exam-hint">ยังไม่มีคนให้จับคู่ด้วย: {spare.map((p) => p.full_name).join(", ")}</p>}
      {noScore.length > 0 && <p className="exam-hint">ยังไม่มีคะแนนกลางภาค {noScore.length} คน: {noScore.map((p) => p.full_name).join(", ")}</p>}
    </>
  );
}
