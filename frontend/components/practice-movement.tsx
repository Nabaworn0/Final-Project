import { ArrowDown, ArrowRight, ArrowUp, Sparkle } from "lucide-react";
import { ALIGNMENT_LABEL, STAGE_INFO, type Alignment, type PracticeResult, type StageCode, type TimingStatus } from "@/lib/api";

const LEVEL: Record<Alignment, number> = { none: 0, low: 1, medium: 2, high: 3 };
const TIMING: Record<TimingStatus, string> = { on_time: "ตรงเวลา", over: "เกินเวลา", under: "สั้นกว่าแผน", missing: "", no_plan: "" };
const CODES: StageCode[] = ["M", "I", "A", "P"];
const SHOWN = 5;

export type Trend = "up" | "same" | "down" | "first" | "none";
const TREND = {
  up: { label: "ดีขึ้น", icon: ArrowUp }, same: { label: "คงที่", icon: ArrowRight }, down: { label: "ลดลง", icon: ArrowDown },
  first: { label: "ซ้อมครั้งแรก", icon: Sparkle }, none: { label: "ยังไม่มีผลซ้อม", icon: null },
} as const;

/** The latest practice against the one before it: a stage counts up when it follows the plan more closely or is now
 * on time, and down the other way; whichever there are more of decides. */
export function trendOf(results: PracticeResult[]): Trend {
  if (results.length === 0) return "none";
  if (results.length === 1) return "first";
  const [before, now] = results.slice(-2);
  let change = 0;
  for (const s of now.stages) {
    const was = before.stages.find((x) => x.code === s.code);
    if (!was) continue;
    change += Math.sign(LEVEL[s.alignment] - LEVEL[was.alignment]);
    if (s.timing !== "no_plan" && was.timing !== "no_plan") change += Number(s.timing === "on_time") - Number(was.timing === "on_time");
  }
  return change > 0 ? "up" : change < 0 ? "down" : "same";
}

export function TrendMark({ results }: { results: PracticeResult[] }) {
  const trend = trendOf(results);
  const { label, icon: Icon } = TREND[trend];
  return <span className={`trend is-${trend}`}>{Icon && <Icon size={17} aria-hidden />} {label}</span>;
}

export const followed = (r: PracticeResult) => `ตรงตามแผน ${r.stages.filter((s) => s.alignment === "high").length} จาก ${r.stages.length} ขั้น`;

/** Each practice, newest first, stage by stage. Its instructor and the student see the same table. */
export function PracticeMovement({ results }: { results: PracticeResult[] }) {
  if (results.length === 0) return <p className="muted">ยังไม่มีผลซ้อมที่เทียบกับแผน</p>;
  const from = Math.max(0, results.length - SHOWN);
  const rows = results.slice(from).map((r, i) => ({ r, n: from + i + 1 })).reverse();
  return (
    <div className="movement">
      <div className="movement-scroll" role="region" aria-label="ผลซ้อมแต่ละครั้ง" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">ครั้งที่</th><th scope="col">เทียบครั้งก่อน</th>{CODES.map((c) => <th key={c} scope="col">{STAGE_INFO[c].split(" / ")[0]}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ r, n }) => (
              <tr key={n}>
                <th scope="row">{n}<small>{new Date(r.practised_at).toLocaleDateString("th-TH", { dateStyle: "medium" })}</small></th>
                <td><TrendMark results={results.slice(0, n)} /></td>
                {CODES.map((c) => {
                  const s = r.stages.find((x) => x.code === c);
                  return <td key={c}>{s ? <><span className={`level is-${s.alignment}`}>{ALIGNMENT_LABEL[s.alignment]}</span><small>{TIMING[s.timing]}</small></> : "–"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {from > 0 && <p className="muted">แสดง {SHOWN} ครั้งล่าสุด จาก {results.length} ครั้ง</p>}
    </div>
  );
}
