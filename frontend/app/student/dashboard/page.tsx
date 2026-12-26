"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExamQueue } from "@/components/exam-queue";
import { ChevronRight, CircleCheck } from "lucide-react";
import {
  api, courseLabel, EXAM_LABEL, loadRubrics, ROOM_STATUS_LABEL, score, thaiDate,
  type ExamKind, type ExamResult, type LessonPlanSummary, type MyExam, type MyWeeklyFeedback, type Rubric,
} from "@/lib/api";

const KINDS: ExamKind[] = ["midterm", "final"];
const REFRESH_MS = 10_000;
type Data = { plans: LessonPlanSummary[]; exams: MyExam[]; weekly: MyWeeklyFeedback[]; results: ExamResult[]; rubrics: Record<string, Rubric> };
type Task = { key: string; text: string; note: string; href: string; action: string };

/** What to do now, the next exam with its live queue beside the scores, then the latest feedback. */
export default function StudentDashboard() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api<LessonPlanSummary[]>("/lesson-plans"), api<MyExam[]>("/me/exams"), api<MyWeeklyFeedback[]>("/me/weekly-feedback"), api<ExamResult[]>("/me/exam-results"),
    ])
      .then(async ([plans, exams, weekly, results]) => setData({ plans, exams, weekly, results, rubrics: await loadRubrics(results.map((r) => r.evaluations[0].rubric_id)) }))
      .catch((e) => setError(e.message));
  }, []);

  // the queue moves while they wait
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") api<MyExam[]>("/me/exams").then((exams) => setData((d) => d && { ...d, exams })).catch(() => {});
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  if (error) return <div className="login-error" role="alert">{error}</div>;
  if (!data) return <p className="muted">กำลังโหลด…</p>;
  const tasks = todo(data.plans, data.exams);

  return (
    <div className="course-workspace dashboard-page">
      <section className="system-card home-tasks">
        <h2>สิ่งที่ต้องทำ {tasks.length > 0 && <span>{tasks.length}</span>}</h2>
        {tasks.length === 0 && <p className="home-done"><CircleCheck size={20} aria-hidden /> ตอนนี้ไม่มีอะไรค้าง</p>}
        {tasks.length > 0 && (
          <ul>
            {tasks.map((t) => (
              <li key={t.key}><Link href={t.href}>
                <span><strong>{t.text}</strong><small>{t.note}</small></span>
                <b>{t.action} <ChevronRight size={18} aria-hidden /></b>
              </Link></li>
            ))}
          </ul>
        )}
      </section>

      {data.exams.length === 0 && <section className="system-card"><p className="muted">ยังไม่ได้อยู่ในรายวิชาใด</p></section>}
      {data.exams.map((m) => {
        const results = data.results.filter((r) => r.enrollment_id === m.enrollment_id);
        const feedback = data.weekly.find((w) => w.enrollment_id === m.enrollment_id)?.feedback ?? [];
        return (
          <div key={m.enrollment_id} className="dashboard-course">
            <h2 className="dashboard-course-title">{courseLabel(m)}</h2>
            <div className="home-pair">
              <NextExam exam={m} results={results} />
              <Scores results={results} rubrics={data.rubrics} />
            </div>
            <section className="system-card weekly-mine">
              <h3>Feedback ล่าสุด</h3>
              {feedback.length === 0 && <p className="muted">ยังไม่มี Feedback จากอาจารย์</p>}
              <div className="weekly-history">
                {feedback.slice(0, 2).map((f) => (
                  <article key={f.id}>
                    <header><strong>สัปดาห์ที่ {f.week}</strong><span>{f.instructor.full_name} · {thaiDate(f.updated_at)}</span></header>
                    <p>{f.comment}</p>
                  </article>
                ))}
              </div>
              {feedback.length > 2 && <Link className="back-link" href="/student/results">ดูทั้งหมด {feedback.length} รายการ →</Link>}
            </section>
          </div>
        );
      })}
    </div>
  );
}

const examOver = (m: MyExam, results: ExamResult[], kind: ExamKind) => {
  const room = m.rooms.find((r) => r.kind === kind);
  return room ? room.status === "ended" : results.some((r) => r.kind === kind);
};

/** Only what the student can act on right now. */
function todo(plans: LessonPlanSummary[], exams: MyExam[]): Task[] {
  const tasks: Task[] = [];
  for (const m of exams) {
    const note = `${m.course} · ${m.cohort}`;
    for (const p of m.incoming) tasks.push({
      key: `in-${p.enrollment_id}-${m.enrollment_id}`, text: `${p.full_name} ขอจับคู่สอบปลายภาคกับคุณ`, note, href: "/student/exams", action: "ตอบคำขอ",
    });
    for (const e of m.entries) if (e.can_edit && !e.topic) tasks.push({
      key: `topic-${e.kind}-${m.enrollment_id}`, text: `กรอกวิชาและเรื่องที่จะสอน ${EXAM_LABEL[e.kind]}`, note, href: "/student/exams", action: "ไปกรอก",
    });
    if (m.pair_mode === "student" && m.team === null && !m.asked && m.incoming.length === 0 && m.candidates.length > 0 && !examOver(m, [], "final")) tasks.push({
      key: `pair-${m.enrollment_id}`, text: "เลือกคู่สอบปลายภาค", note, href: "/student/exams", action: "เลือกคู่",
    });
  }
  if (plans.length === 0) tasks.push({
    key: "plan", text: "อัปโหลดแผนการสอน", note: "ต้องมีแผนก่อน จึงส่งการฝึกซ้อมได้", href: "/student/lesson-plans/upload", action: "อัปโหลด",
  });
  const unchecked = plans.filter((p) => !p.edited_by_owner);
  if (unchecked.length > 0) tasks.push({
    key: "check", text: unchecked.length === 1 ? "ตรวจขั้นการสอนในแผน" : `ตรวจขั้นการสอนในแผน ${unchecked.length} แผน`,
    note: unchecked.length === 1 ? unchecked[0].title : "ดูว่าขั้นการสอนและเวลาที่ระบบอ่านมาถูกต้อง", href: unchecked.length === 1 ? `/student/lesson-plans/${unchecked[0].id}` : "/student/lesson-plans", action: "ไปตรวจ",
  });
  return tasks;
}

function NextExam({ exam: m, results }: { exam: MyExam; results: ExamResult[] }) {
  const kind = KINDS.find((k) => m.rooms.some((r) => r.kind === k && r.status === "running")) ?? KINDS.find((k) => !examOver(m, results, k));
  if (!kind) return (
    <section className="system-card home-exam"><h3>การสอบ</h3><p className="home-done"><CircleCheck size={20} aria-hidden /> สอบครบทั้งกลางภาคและปลายภาคแล้ว</p></section>
  );
  const room = m.rooms.find((r) => r.kind === kind);
  const topic = m.entries.find((e) => e.kind === kind)?.topic;
  return (
    <section className="system-card home-exam">
      <header><h3>{EXAM_LABEL[kind]}</h3>{room && <b className={`exam-badge is-${room.status}`}>{ROOM_STATUS_LABEL[room.status]}</b>}</header>
      {!room && <p className="muted">อาจารย์ยังไม่ได้จัดกลุ่มสอบ</p>}
      {room && <ExamQueue room={room} />}
      <dl>
        {room && <>
          <div><dt>วันและเวลา</dt><dd>{room.starts_at ? thaiDate(room.starts_at) : "ยังไม่ระบุ"}</dd></div>
          <div><dt>ห้องสอบ</dt><dd>{room.place ?? "ยังไม่ระบุ"}</dd></div>
          <div><dt>กลุ่มสอบ</dt><dd>{room.number}</dd></div>
        </>}
        {kind === "final" && <div><dt>คู่สอบ</dt><dd>{m.partners.map((p) => p.full_name).join(", ") || "ยังไม่มีคู่"}</dd></div>}
        {topic && <div><dt>เรื่องที่จะสอน</dt><dd>{topic}</dd></div>}
      </dl>
      <Link className="back-link" href="/student/exams">ดูการสอบทั้งหมด →</Link>
    </section>
  );
}

function Scores({ results, rubrics }: { results: ExamResult[]; rubrics: Record<string, Rubric> }) {
  const mid = results.find((r) => r.kind === "midterm");
  const fin = results.find((r) => r.kind === "final");
  const change = mid?.average_total != null && fin?.average_total != null ? fin.average_total - mid.average_total : null;
  const latest = fin ?? mid;
  const weak = latest ? weakest(rubrics[latest.evaluations[0].rubric_id], latest.average_criteria) : [];
  return (
    <section className="system-card home-scores">
      <header><h3>คะแนนสอบ</h3>{latest && <Link className="back-link" href="/student/results">ดูคะแนนแต่ละข้อ →</Link>}</header>
      <div className="stat-tiles">
        {KINDS.map((kind) => {
          const r = kind === "midterm" ? mid : fin;
          return <div key={kind}><span>{EXAM_LABEL[kind]}</span><strong>{score(r?.average_total)}{r && <em> / 100</em>}</strong><small>{r ? `เฉลี่ยจากกรรมการ ${r.evaluations.length} คน` : "ยังไม่มีผล"}</small></div>;
        })}
      </div>
      {change !== null && <p className="home-change">{change > 0 ? `▲ ปลายภาคสูงกว่ากลางภาค ${score(change)} คะแนน` : change < 0 ? `▼ ปลายภาคต่ำกว่ากลางภาค ${score(-change)} คะแนน` : "คะแนนเท่ากันทั้งสองครั้ง"}</p>}
      {latest && weak.length > 0 && (
        <div className="focus-list">
          <strong>ควรพัฒนา (ข้อที่ได้คะแนนน้อยที่สุดจาก{EXAM_LABEL[latest.kind]})</strong>
          <ul>{weak.map(({ c, ratio }) => <li key={c.number}>{c.number}. {c.title} <span>{Math.round(ratio! * 100)}%</span></li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** The three rubric points with the lowest share of their maximum. */
function weakest(rubric: Rubric, criteria: { score: number | null; max_score: number }[]) {
  return rubric.criteria
    .map((c, i) => ({ c, ratio: criteria[i]?.score == null ? null : criteria[i].score! / c.max_score }))
    .filter((x) => x.ratio !== null && x.ratio < 1)
    .sort((a, b) => a.ratio! - b.ratio!)
    .slice(0, 3);
}
