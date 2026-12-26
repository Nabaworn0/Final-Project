"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCheck } from "lucide-react";
import { useRoom } from "@/components/chosen-room";
import { sameRoom } from "@/components/cohort-bar";
import { DeleteButton } from "@/components/item-actions";
import { api, type AttendanceSheet, type AttendanceStatus, type CourseDetail } from "@/lib/api";

const WEEKS = 16;
const POLL_MS = 4000;
const MARKS: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "มา" },
  { value: "late", label: "สาย" },
  { value: "absent", label: "ขาด" },
  { value: "leave", label: "ลา" },
];

/**
 * Taking attendance for one room, week by week. Each group's instructor can mark their own group at the
 * same time: the sheet reloads every few seconds, so marks made on another screen show up here too.
 */
export function AttendanceSheetView({ courseId, room, tools, onRemoved }: {
  courseId: string;
  room: string;
  /** buttons at the top right, e.g. the roster import; `reload` loads the sheet again */
  tools?: (cohortId: string, reload: () => void) => ReactNode;
  /** after a student was taken out of the room */
  onRemoved?: () => void;
}) {
  const { choose } = useRoom();
  const [cohortId, setCohortId] = useState<string | null>(null);
  const [week, setWeek] = useState(1);
  const [group, setGroup] = useState<string>("all");
  const [view, setView] = useState<"week" | "term">("week");
  // bumped by the page (after a roster import) to load the sheet again
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [sheet, setSheet] = useState<AttendanceSheet | null>(null);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);
  const saving = useRef(0);
  const weeksRef = useRef<HTMLDivElement>(null);
  const storeKey = cohortId ? `ced-attendance-week:${cohortId}` : null;

  useEffect(() => {
    api<CourseDetail>(`/courses/${courseId}`).then((c) => {
      const found = c.cohorts.find((x) => sameRoom(x.name, room));
      if (!found) { setError(`ไม่พบห้อง ${room} ในรายวิชานี้`); return; }
      setCohortId(found.id);
      choose({ courseId, id: found.id, name: found.name }); // every other menu now opens this room
      const saved = Number(localStorage.getItem(`ced-attendance-week:${found.id}`));
      if (saved >= 1 && saved <= WEEKS) setWeek(saved);
    }).catch((e) => setError(e.message));
  }, [courseId, room, choose]);

  const load = useCallback(() => {
    if (!cohortId || saving.current) return;
    api<AttendanceSheet>(`/cohorts/${cohortId}/attendance?week=${week}`).then((s) => {
      if (saving.current) return; // a newer mark is on its way; the next poll picks it up
      setSheet(s);
      setUpdated(new Date());
      setError("");
    }).catch((e) => setError(e.message));
  }, [cohortId, week]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, tick]);

  // keep the chosen week in sight in the scrolling strip
  useEffect(() => {
    weeksRef.current?.querySelector<HTMLElement>(".is-on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [week]);

  function pickWeek(w: number) {
    setWeek(w);
    setSheet(null);
    if (storeKey) localStorage.setItem(storeKey, String(w));
  }

  async function mark(changes: { student_id: string; status: AttendanceStatus | null }[]) {
    if (!cohortId || changes.length === 0) return;
    const next = new Map(changes.map((c) => [c.student_id, c.status]));
    setSheet((s) => s && { ...s, rows: s.rows.map((r) => (next.has(r.student.id) ? { ...r, status: next.get(r.student.id) ?? null } : r)) });
    saving.current += 1;
    try {
      await api(`/cohorts/${cohortId}/attendance`, { method: "PUT", json: changes.map((c) => ({ ...c, week })) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      saving.current -= 1;
      load();
    }
  }

  // the group filter appears once the students have been put into groups
  const groups = [...new Set((sheet?.rows ?? []).map((r) => r.group_number).filter((g): g is number => g !== null))].sort((a, b) => a - b);
  const rows = (sheet?.rows ?? []).filter((r) => group === "all" || String(r.group_number) === group);
  const count = (s: AttendanceStatus | null) => rows.filter((r) => r.status === s).length;
  const unmarked = rows.filter((r) => !r.status);

  return (
    <section className="attendance" aria-label={`เช็คชื่อห้อง ${room}`}>
      <div className="attendance-top">
      <div className="segmented attendance-view" role="group" aria-label="มุมมอง">
        <button type="button" aria-pressed={view === "week"} className={view === "week" ? "is-on" : ""} onClick={() => setView("week")}>เช็คชื่อรายสัปดาห์</button>
        <button type="button" aria-pressed={view === "term"} className={view === "term" ? "is-on" : ""} onClick={() => setView("term")}>สรุปทั้งเทอม</button>
      </div>
      {cohortId && tools?.(cohortId, reload)}
      </div>
      {view === "week" && <div className="attendance-weeks" ref={weeksRef} role="group" aria-label="สัปดาห์">
        {Array.from({ length: WEEKS }, (_, i) => i + 1).map((w) => (
          <button key={w} type="button" aria-pressed={w === week} className={w === week ? "is-on" : ""} onClick={() => pickWeek(w)}>
            <small>สัปดาห์</small>{w}
          </button>
        ))}
      </div>}

      {view === "term" && sheet && <TermSummary room={room} rows={rows} groups={groups} group={group} setGroup={setGroup} />}

      {view === "week" && <div className="attendance-panel">
        <div className="attendance-head">
          <div>
            <h3>เช็คชื่อ · ห้อง {room} · สัปดาห์ที่ {week}</h3>
            <p className="attendance-live" aria-live="polite">
              <span className="live-dot" aria-hidden /> อัปเดตอัตโนมัติ{updated ? ` · ล่าสุด ${updated.toLocaleTimeString("th-TH")}` : ""}
            </p>
          </div>
          <button type="button" className="attendance-all" disabled={!unmarked.length}
            onClick={() => mark(unmarked.map((r) => ({ student_id: r.student.id, status: "present" })))}>
            <CheckCheck size={18} aria-hidden /> ที่เหลือมาทั้งหมด ({unmarked.length})
          </button>
        </div>

        {groups.length > 1 && (
          <div className="attendance-groups" role="group" aria-label="กลุ่ม">
            <GroupButtons groups={groups} group={group} setGroup={setGroup} />
          </div>
        )}

        <div className="attendance-counts">
          {MARKS.map((m) => <span key={m.value} className={`is-${m.value}`}>{m.label} <b>{count(m.value)}</b></span>)}
          <span className="is-none">ยังไม่เช็ค <b>{count(null)}</b></span>
        </div>

        {error && <p className="form-message is-error" role="alert">{error}</p>}
        {!sheet && !error && <p className="muted">กำลังโหลด…</p>}
        {sheet && rows.length === 0 && <p className="muted">ห้องนี้ยังไม่มีนักศึกษา — นำเข้าไฟล์ Excel จากหน้าการ์ดห้อง</p>}
        {sheet && rows.length > 0 && (
          <div className="course-table-wrap">
            <table className="result-table attendance-table">
              <thead><tr><th>ลำดับ</th><th>รหัสนักศึกษา</th><th>ชื่อ–สกุล</th><th>กลุ่ม</th><th>สัปดาห์ที่ {week}</th><th>สะสม</th><th>นำออก</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.student.id} className={r.status ? `is-${r.status}` : ""}>
                    <td>{r.seq}</td>
                    <td>{r.student.student_number}</td>
                    <td>{r.student.full_name}</td>
                    <td>{r.group_number ?? "–"}</td>
                    <td>
                      <div className="attendance-marks" role="radiogroup" aria-label={`สถานะ ${r.student.full_name}`}>
                        {MARKS.map((m) => (
                          <button key={m.value} type="button" role="radio" aria-checked={r.status === m.value}
                            className={`mark-${m.value}${r.status === m.value ? " is-on" : ""}`}
                            title={r.status === m.value ? "กดอีกครั้งเพื่อล้าง" : undefined}
                            onClick={() => mark([{ student_id: r.student.id, status: r.status === m.value ? null : m.value }])}>
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="attendance-totals">
                      {MARKS.filter((m) => r.totals[m.value]).map((m) => `${m.label} ${r.totals[m.value]}`).join(" · ") || "–"}
                    </td>
                    <td>
                      <DeleteButton verb="นำออก" what={` ${r.student.full_name} จากห้อง ${room}`}
                        note="การเช็คชื่อของคนนี้ในห้องนี้จะถูกลบ ส่วนบัญชี แผนการสอน และคลิปยังอยู่ · ถ้ามีคะแนนสอบหรือ Feedback แล้วจะนำออกไม่ได้"
                        run={() => api(`/cohorts/${cohortId}/students/${r.student.id}`, { method: "DELETE" })}
                        onDone={() => { reload(); onRemoved?.(); }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>}
    </section>
  );
}

function GroupButtons({ groups, group, setGroup }: { groups: number[]; group: string; setGroup: (g: string) => void }) {
  return (
    <>
      {["all", ...groups.map(String)].map((g) => (
        <button key={g} type="button" aria-pressed={g === group} className={g === group ? "is-on" : ""} onClick={() => setGroup(g)}>
          {g === "all" ? "ทุกกลุ่ม" : `กลุ่ม ${g}`}
        </button>
      ))}
    </>
  );
}

/** How often each student came over the whole term: every week marked so far, from the totals of the sheet. */
function TermSummary({ room, rows, groups, group, setGroup }: {
  room: string; rows: AttendanceSheet["rows"]; groups: number[]; group: string; setGroup: (g: string) => void;
}) {
  const marked = (r: AttendanceSheet["rows"][number]) => MARKS.reduce((n, m) => n + (r.totals[m.value] ?? 0), 0);
  const rate = (r: AttendanceSheet["rows"][number]) => {
    const n = marked(r);
    return n ? Math.round((((r.totals.present ?? 0) + (r.totals.late ?? 0)) / n) * 100) : null;
  };
  return (
    <div className="attendance-panel">
      <div className="attendance-head">
        <div>
          <h3>สรุปการเข้าเรียนทั้งเทอม · ห้อง {room}</h3>
          <p className="attendance-live">นับทุกสัปดาห์ที่เช็คชื่อแล้ว · ร้อยละการเข้าเรียนนับ มา + สาย</p>
        </div>
      </div>
      {groups.length > 1 && <div className="attendance-groups" role="group" aria-label="กลุ่ม"><GroupButtons groups={groups} group={group} setGroup={setGroup} /></div>}
      {rows.length === 0 ? <p className="muted">ห้องนี้ยังไม่มีนักศึกษา</p> : (
        <div className="course-table-wrap">
          <table className="result-table attendance-table attendance-term">
            <thead><tr><th>ลำดับ</th><th>รหัสนักศึกษา</th><th>ชื่อ–สกุล</th><th>กลุ่ม</th>{MARKS.map((m) => <th key={m.value}>{m.label}</th>)}<th>เช็คแล้ว</th><th>ร้อยละการเข้าเรียน</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const pct = rate(r);
                return (
                  <tr key={r.student.id}>
                    <td>{r.seq}</td><td>{r.student.student_number}</td><td>{r.student.full_name}</td><td>{r.group_number ?? "–"}</td>
                    {MARKS.map((m) => <td key={m.value} className={`term-${m.value}`}>{r.totals[m.value] ?? 0}</td>)}
                    <td>{marked(r)} สัปดาห์</td>
                    <td className={pct !== null && pct < 80 ? "term-low" : ""}>{pct === null ? "–" : `${pct}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
