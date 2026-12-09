"use client";

import { useState } from "react";
import { score } from "@/lib/api";

export type ChartCriterion = { number: number; title: string; max_score: number };
export type ChartSeries = { key: string; label: string; color: string; values: (number | null)[] };

const pct = (v: number, max: number) => Math.round((v / max) * 100);

/** Paired horizontal bars: each rubric point as % of its maximum, one bar per series (e.g. midterm, final). */
export function CriteriaChart({ criteria, series, caption }: { criteria: ChartCriterion[]; series: ChartSeries[]; caption: string }) {
  const [table, setTable] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const shown = series.filter((s) => s.values.some((v) => v !== null));

  return (
    <figure className="crit-chart">
      <figcaption>
        <span>{caption}</span>
        <span className="crit-chart-tools">
          {shown.length > 1 && <span className="crit-legend">{shown.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</span>}
          <button type="button" className="link-button" onClick={() => setTable(!table)}>{table ? "ดูเป็นกราฟ" : "ดูเป็นตาราง"}</button>
        </span>
      </figcaption>
      {shown.length === 0 && <p className="muted">ยังไม่มีคะแนน</p>}
      {shown.length > 0 && table && (
        <div className="course-table-wrap"><table className="result-table">
          <thead><tr><th>จุดประเมิน</th><th>เต็ม</th>{shown.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
          <tbody>{criteria.map((c, i) => (
            <tr key={c.number}><td>{c.number}. {c.title}</td><td>{c.max_score}</td>
              {shown.map((s) => <td key={s.key}>{s.values[i] === null ? "–" : `${score(s.values[i])} (${pct(s.values[i]!, c.max_score)}%)`}</td>)}</tr>
          ))}</tbody>
        </table></div>
      )}
      {shown.length > 0 && !table && (
        <div className="crit-chart-body" onMouseLeave={() => setTip(null)}>
          {criteria.map((c, i) => (
            <div className="crit-row" key={c.number}>
              <span className="crit-name" title={c.title}><b>{c.number}</b> {c.title}</span>
              <div className="crit-bars">
                {shown.map((s) => {
                  const v = s.values[i];
                  const text = `${c.number}. ${c.title} · ${s.label} ${v === null ? "ไม่มีคะแนน" : `${score(v)} / ${c.max_score} (${pct(v, c.max_score)}%)`}`;
                  return (
                    <div className="crit-track" key={s.key}
                      onMouseMove={(e) => { const box = e.currentTarget.closest(".crit-chart-body")!.getBoundingClientRect(); setTip({ x: e.clientX - box.left, y: e.clientY - box.top, text }); }}>
                      {v !== null && <span className="crit-bar" style={{ width: `${Math.max(pct(v, c.max_score), 1)}%`, background: s.color }} />}
                      <em>{v === null ? "–" : `${pct(v, c.max_score)}%`}</em>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {tip && <div className="chart-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
        </div>
      )}
    </figure>
  );
}
