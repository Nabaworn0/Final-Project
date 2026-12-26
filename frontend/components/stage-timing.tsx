import Link from "next/link";
import { STAGE_INFO, type StageTiming, type TimingStatus } from "@/lib/api";

const STATUS: Record<TimingStatus, { label: string; icon: string }> = {
  on_time: { label: "ตรงเวลา", icon: "✓" },
  over: { label: "เกินเวลา", icon: "▲" },
  under: { label: "สั้นกว่าแผน", icon: "▼" },
  // AI only did not find it: the student may have taught it in words the model missed
  missing: { label: "ระบบไม่พบช่วงนี้", icon: "✕" },
  no_plan: { label: "แผนไม่ได้ระบุเวลา", icon: "–" },
};

const min = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function headline(t: StageTiming) {
  if (t.status === "over") return `เกิน ${min(Math.abs(t.diff_min ?? 0))} นาที`;
  if (t.status === "under") return `ขาด ${min(Math.abs(t.diff_min ?? 0))} นาที`;
  if (t.status === "missing") return STATUS.missing.label;
  if (t.status === "no_plan") return `${min(t.actual_min)} นาที`;
  return "ตรงเวลา";
}

/** Plan vs. taught time per M-I-A-P stage: two aligned strips, then one card per stage. */
export function StageTimingView({ timing, onSeek, planHref }: { timing: StageTiming[]; onSeek: (s: number) => void; planHref?: string }) {
  if (timing.length === 0) return null;
  const planned = timing.reduce((s, t) => s + (t.planned_min ?? 0), 0);
  const actual = timing.reduce((s, t) => s + t.actual_min, 0);
  const scale = Math.max(planned, actual) || 1;
  const withPlan = timing.filter((t) => t.planned_min);
  const onTime = withPlan.filter((t) => t.status === "on_time").length;

  const strip = (label: string, total: number, value: (t: StageTiming) => number) => (
    <div className="timing-strip-row">
      <div><strong>{label}</strong><small>{min(Math.round(total * 10) / 10)} นาที</small></div>
      <div className="timing-strip">
        {timing.filter((t) => value(t) > 0).map((t) => {
          const width = (value(t) / scale) * 100;
          return (
            <span key={t.code} className={`tl-${t.code}`} style={{ width: `${width}%` }} title={`${t.code} ${STAGE_INFO[t.code]} ${min(value(t))} นาที`}>
              {width >= 7 && <>{t.code} {min(value(t))}′</>}
            </span>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="stage-timing">
      <div className="stage-timing-head">
        <h3>เวลาสอนเทียบกับแผน</h3>
        {withPlan.length > 0 && <p>สอนตรงเวลา <b>{onTime}</b> จาก {withPlan.length} ขั้น</p>}
      </div>
      {planned > 0 ? strip("ตามแผน", planned, (t) => t.planned_min ?? 0) : (
        <p className="timing-no-plan">
          แผนการสอนนี้ยังไม่ได้ระบุเวลาของแต่ละขั้น จึงยังเทียบกับแผนไม่ได้ ด้านล่างเป็นเวลาที่สอนจริง
          {planHref && <> · <Link href={planHref}>กรอกนาทีของแต่ละขั้นในแผน →</Link></>}
        </p>
      )}
      {strip("สอนจริง", actual, (t) => t.actual_min)}
      <div className="timing-cards">
        {timing.map((t) => (
          <article key={t.code} className={`timing-card is-${t.status}`}>
            <header><span className={`timing-code tl-${t.code}`}>{t.code}</span>{STAGE_INFO[t.code]}</header>
            <strong aria-label={STATUS[t.status].label}><span aria-hidden="true">{STATUS[t.status].icon}</span> {headline(t)}</strong>
            <p>แผน {t.planned_min != null ? min(t.planned_min) : "—"} นาที → จริง {min(t.actual_min)} นาที</p>
            {t.start_s != null && <button type="button" className="link-button" onClick={() => onSeek(t.start_s!)}>▶ ฟังช่วงนี้</button>}
          </article>
        ))}
      </div>
      <p className="muted small">คลาดจากแผนไม่เกิน 20% (ขั้นสั้นยอมคลาดได้ 1 นาที) ถือว่าตรงเวลา · เวลาจริงนับรวมช่วงเงียบ คำนวณจากการแบ่งขั้นของระบบ ใช้ประกอบการฝึก</p>
    </div>
  );
}
