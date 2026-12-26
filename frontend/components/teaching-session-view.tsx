"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleStop } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import { askConfirm } from "@/components/confirm-dialog";
import { JobStatus } from "@/components/job-status";
import { StageTimingView } from "@/components/stage-timing";
import { YouTubePlayer, type PlayerHandle } from "@/components/youtube-player";
import {
  ALIGNMENT_LABEL, api, ApiError, clock, isActive, SOURCE_LABEL, STAGE_INFO, thaiDate,
  type Analysis, type TeachingSession, type Transcript,
} from "@/lib/api";

const POLL_MS = 4000;

const listHref = "/student/teaching-sessions";
const planBase = "/student/lesson-plans";

/** One practice recording: the player (YouTube or audio), the transcript that follows it, and the AI comparison with the plan. */
export function TeachingSessionView({ id }: { id: string }) {
  const router = useRouter();
  const player = useRef<PlayerHandle>(null);
  const [ts, setTs] = useState<TeachingSession | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [follow, setFollow] = useState(true);
  const [pollKey, setPollKey] = useState(0);
  const [cancelling, setCancelling] = useState(false);

  const loadResults = useCallback(async () => {
    const optional = <T,>(p: Promise<T>) => p.catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
    const [t, a] = await Promise.all([
      optional(api<Transcript>(`/teaching-sessions/${id}/transcript`)),
      optional(api<Analysis>(`/teaching-sessions/${id}/analysis`)),
    ]);
    setTranscript(t);
    setAnalysis(a);
  }, [id]);

  // Load once, then poll while a job is running; fetch results when it finishes.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const next = await api<TeachingSession>(`/teaching-sessions/${id}`);
        if (stop) return;
        setTs(next);
        if (isActive(next.latest_job)) timer = setTimeout(tick, POLL_MS);
        else if (next.latest_job) await loadResults();
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [id, pollKey, loadResults]);

  async function reanalyze() {
    try {
      setTs(await api<TeachingSession>(`/teaching-sessions/${id}/analyze`, { method: "POST" }));
      setTranscript(null);
      setAnalysis(null);
      setPollKey((k) => k + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function cancel() {
    if (!(await askConfirm({
      title: "หยุดการวิเคราะห์ครั้งนี้?", target: ts?.title, tone: "warn", icon: CircleStop,
      confirmLabel: "หยุดวิเคราะห์", cancelLabel: "วิเคราะห์ต่อ",
      note: "คลิปและผลครั้งก่อน (ถ้ามี) ยังอยู่ และเริ่มวิเคราะห์ใหม่ได้ภายหลัง",
    }))) return;
    setCancelling(true);
    setError("");
    try {
      setTs(await api<TeachingSession>(`/teaching-sessions/${id}/cancel`, { method: "POST" }));
    } catch (e) {
      // 409: it finished just before the click; the reload below shows the result
      if (!(e instanceof ApiError && e.status === 409)) setError((e as Error).message);
    } finally {
      setCancelling(false);
      setPollKey((k) => k + 1);
    }
  }

  async function remove() {
    if (!(await askConfirm({
      title: "ลบการซ้อมสอนนี้?", target: ts?.title, permanent: true, confirmLabel: "ลบ",
      note: ts?.source === "audio" ? "ไฟล์เสียง ข้อความถอดเสียง และผลวิเคราะห์จะถูกลบทั้งหมด"
        : "ข้อความถอดเสียงและผลวิเคราะห์จะถูกลบ ส่วนคลิปบน YouTube ยังอยู่",
    }))) return;
    try {
      await api(`/teaching-sessions/${id}`, { method: "DELETE" });
      router.replace(listHref);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!ts) return <div className="plan-detail">{error ? <p className="form-message is-error" role="alert">{error}</p> : <p>กำลังโหลด…</p>}</div>;

  const job = ts.latest_job;
  // the result is from an earlier run when the latest one failed or is still running
  const previous = analysis !== null && job !== null && job.id !== analysis.job_id;
  // stage colours line up with the transcript only when both come from the same run
  const labels = analysis && transcript && analysis.job_id === transcript.job_id ? analysis.segment_stages : null;
  const segments = transcript?.segments ?? [];
  const current = segments.findIndex((s) => now >= s.start && now < s.end);
  const duration = transcript?.duration_s || segments.at(-1)?.end || 0;

  return (
    <div className="plan-detail session-detail">
      <div className="plan-detail-bar">
        <div>
          {!isActive(job) && <button type="button" className="solid-link" onClick={reanalyze}>{!job ? "เริ่มวิเคราะห์" : job.status === "failed" ? "ลองวิเคราะห์ใหม่" : "วิเคราะห์ใหม่"}</button>}
          {isActive(job) && <button type="button" className="solid-link" onClick={cancel} disabled={cancelling}>{cancelling ? "กำลังยกเลิก…" : "ยกเลิกการวิเคราะห์"}</button>}
          <button type="button" className="danger-link" onClick={remove}>ลบ</button>
        </div>
      </div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}

      <section className="system-card extraction-summary">
        <div><p className="card-label">{SOURCE_LABEL[ts.source]}</p><h2>{ts.title}</h2></div>
        <dl>
          <div><dt>ส่งเมื่อ</dt><dd>{thaiDate(ts.created_at)}</dd></div>
          <div><dt>แผนการสอน</dt><dd>{ts.lesson_plan_id ? <Link href={`${planBase}/${ts.lesson_plan_id}`}>{ts.lesson_plan_title} ↗</Link> : "ไม่ได้เลือก (ถอดเสียงอย่างเดียว)"}</dd></div>
          <div><dt>สถานะ</dt><dd><JobStatus job={job} /></dd></div>
        </dl>
        {job?.status === "failed" && <div className="extraction-warning"><strong>วิเคราะห์ไม่สำเร็จ</strong><p>{job.error}</p></div>}
        {isActive(job) && <p className="session-note">ระบบกำลังทำงานเบื้องหลัง ปิดหน้านี้ได้ การสอน 30–50 นาทีอาจใช้เวลาหลายชั่วโมงบนเครื่องปัจจุบัน</p>}
      </section>

      <div className="session-grid">
        <section className="system-card session-player">
          {ts.source === "youtube" && ts.youtube_id
            ? <YouTubePlayer ref={player} videoId={ts.youtube_id} onTime={setNow} />
            : <AudioPlayer ref={player} src={`/api/v1/teaching-sessions/${ts.id}/audio`} filename={ts.audio_filename} onTime={setNow} />}
          {duration > 0 && (
            <div className="stage-timeline" aria-label="ช่วงเวลาของแต่ละขั้นในคลิป">
              {segments.map((s, i) => {
                const stage = labels?.[i] ?? "O";
                return <button key={i} type="button" className={`tl-seg tl-${stage}`} title={`${clock(s.start)} · ${stage === "O" ? "อื่น ๆ" : STAGE_INFO[stage]}`}
                  style={{ left: `${(s.start / duration) * 100}%`, width: `${((s.end - s.start) / duration) * 100}%` }}
                  onClick={() => player.current?.seek(s.start)} />;
              })}
              <i className="tl-now" style={{ left: `${Math.min(100, (now / duration) * 100)}%` }} />
            </div>
          )}
          {analysis && <p className="tl-legend">{(["M", "I", "A", "P"] as const).map((c) => <span key={c} className={`tl-key tl-${c}`}>{c} {STAGE_INFO[c]}</span>)}<span className="tl-key tl-O">อื่น ๆ</span></p>}
        </section>

        <section className="system-card transcript-panel">
          <div className="transcript-head">
            <div><h2>ข้อความถอดเสียง</h2></div>
            {segments.length > 0 && <label className="follow-toggle"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> เลื่อนตาม{ts.source === "audio" ? "เสียง" : "วิดีโอ"}</label>}
          </div>
          {!transcript && <p className="muted">{isActive(job) ? "จะแสดงเมื่อถอดเสียงเสร็จ" : "ยังไม่มีข้อความถอดเสียง"}</p>}
          {transcript && (
            <ol className="transcript-list">
              {segments.map((s, i) => {
                const stage = labels?.[i];
                return (
                  <li key={i} className={i === current ? "is-now" : ""} ref={i === current && follow ? (el) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" }) : undefined}>
                    <button type="button" onClick={() => player.current?.seek(s.start)}>{clock(s.start)}</button>
                    {stage && <span className={`seg-tag tl-${stage}`}>{stage}</span>}
                    <p>{s.text}</p>
                  </li>
                );
              })}
            </ol>
          )}
          {transcript && <p className="muted small">ถอดเสียงด้วย {transcript.engine} · ความยาว {clock(transcript.duration_s)} · ข้อความจากระบบอัตโนมัติอาจสะกดผิด</p>}
        </section>
      </div>

      {(ts.lesson_plan_id || analysis) && (
        <section className="system-card analysis-panel">
          <h2>เทียบการสอนจริงกับแผน (ขั้น M-I-A-P)</h2>
          <p className="ai-note">ผลนี้เป็นข้อเสนอแนะจากระบบอัตโนมัติ ไม่ใช่คะแนน อาจารย์ผู้ประเมินเป็นผู้ตัดสิน</p>
          {analysis && (
            <p className="analysis-meta">
              {previous && <span className="result-old">ผลครั้งก่อน · ครั้งล่าสุด{job?.status === "failed" ? "ไม่สำเร็จ" : "ยังวิเคราะห์ไม่เสร็จ"}</span>}
              {analysis.plan_version_no ? `เทียบกับแผนฉบับที่ ${analysis.plan_version_no}` : "แผนฉบับที่ใช้ถูกลบไปแล้ว"}
              {analysis.analyzed_at && <> · วิเคราะห์เมื่อ {thaiDate(analysis.analyzed_at)}</>}
            </p>
          )}
          {!analysis && <p className="muted">{isActive(job) ? "จะแสดงเมื่อวิเคราะห์เสร็จ" : "ยังไม่มีผลวิเคราะห์"}</p>}
          {analysis && <StageTimingView timing={analysis.timing} onSeek={(s) => player.current?.seek(s)}
            planHref={ts.lesson_plan_id ? `${planBase}/${ts.lesson_plan_id}` : undefined} />}
          {analysis && (
            <div className="stage-results">
              {analysis.stages.map((st) => (
                <article key={st.code} className={`stage-result align-${st.alignment}`}>
                  <header>
                    <span className={`stage-code tl-${st.code}`}>{st.code}</span>
                    <div><strong>{STAGE_INFO[st.code]}</strong>
                      <small>แผน {st.planned_min ?? "—"} นาที · ใช้จริง {analysis.timing.find((t) => t.code === st.code)?.actual_min ?? st.actual_min} นาที
                        {st.start_s != null && <> · <button type="button" className="link-button" onClick={() => player.current?.seek(st.start_s!)}>{clock(st.start_s)}–{clock(st.end_s ?? st.start_s)}</button></>}
                      </small>
                    </div>
                    <span className="align-badge">{ALIGNMENT_LABEL[st.alignment]}</span>
                  </header>
                  {st.comment && <p>{st.comment}</p>}
                  {st.taught.length > 0 && <><h4>สิ่งที่สอนแล้ว</h4><ul>{st.taught.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
                  {st.missing.length > 0 && <><h4>ยังไม่พบ / ขาด</h4><ul className="missing">{st.missing.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
                </article>
              ))}
            </div>
          )}
          {analysis && <p className="muted small">วิเคราะห์ด้วย {analysis.model} · ใช้เวลา {Math.round(analysis.processing_s / 60)} นาที · {thaiDate(analysis.created_at)}</p>}
        </section>
      )}
    </div>
  );
}
