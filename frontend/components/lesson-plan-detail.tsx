"use client";

import { useState } from "react";
import { api, STAGE_INFO, thaiDate, type LessonPlan, type StageCode } from "@/lib/api";

const CODES: StageCode[] = ["M", "I", "A", "P"];
type Draft = { title: string; duration: string; objectives: string; assessment: string; stages: Record<StageCode, { on: boolean; content: string; minutes: string }> };

function toDraft(plan: LessonPlan): Draft {
  const s = plan.versions.at(-1)!.structured;
  const stages = Object.fromEntries(CODES.map((code) => {
    const found = s.stages.find((x) => x.code === code);
    return [code, { on: !!found, content: found?.content ?? "", minutes: found?.minutes == null ? "" : String(found.minutes) }];
  })) as Draft["stages"];
  return { title: s.title, duration: String(s.duration_minutes), objectives: s.objectives, assessment: s.assessment, stages };
}

/** One lesson plan: what the extractor found (M-I-A-P stages, minutes) and its file versions. */
export function LessonPlanDetail({ plan, editable, onChange }: { plan: LessonPlan; editable: boolean; onChange?: (p: LessonPlan) => void }) {
  const latest = plan.versions.at(-1)!;
  const s = latest.structured;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  const plannedTotal = s.stages.reduce((sum, st) => sum + (st.minutes ?? 0), 0);

  async function save() {
    if (!draft) return;
    const stages = CODES.filter((c) => draft.stages[c].on).map((code) => ({
      code, content: draft.stages[code].content, minutes: draft.stages[code].minutes === "" ? null : Number(draft.stages[code].minutes),
    }));
    if (stages.length === 0) return setMessage({ text: "ต้องมีอย่างน้อย 1 ขั้น", error: true });
    setSaving(true);
    try {
      const updated = await api<LessonPlan>(`/lesson-plans/${plan.id}/structure`, {
        method: "PUT",
        json: { title: draft.title, duration_minutes: Number(draft.duration), objectives: draft.objectives, assessment: draft.assessment, stages },
      });
      onChange?.(updated);
      setDraft(null);
      setMessage({ text: "บันทึกการแก้ไขแล้ว ระบบจะใช้ข้อมูลนี้เทียบกับคลิปฝึกสอน" });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  const stageField = (code: StageCode) => draft!.stages[code];
  const setStage = (code: StageCode, patch: Partial<Draft["stages"][StageCode]>) =>
    setDraft({ ...draft!, stages: { ...draft!.stages, [code]: { ...draft!.stages[code], ...patch } } });

  return (
    <>
      <section className="system-card extraction-summary">
        <div>
          <p className="card-label">LESSON PLAN · เวอร์ชัน {latest.version_no}</p>
          <h2>{plan.title}</h2>
        </div>
        <dl>
          <div><dt>เจ้าของแผน</dt><dd>{plan.owner.full_name}{plan.owner.student_number ? ` · ${plan.owner.student_number}` : ""}</dd></div>
          <div><dt>เวลาทั้งคาบ</dt><dd>{s.duration_minutes} นาที{plannedTotal ? ` (รวมขั้น ${plannedTotal} นาที)` : ""}</dd></div>
          <div><dt>สถานะข้อมูล</dt><dd>{s.edited_by_owner ? "นักศึกษาตรวจแก้แล้ว" : `ระบบแยกอัตโนมัติ · ความมั่นใจ ${s.mapping_confidence}`}</dd></div>
        </dl>
        {!s.edited_by_owner && s.warnings.length > 0 && (
          <div className="extraction-warning"><strong>ควรตรวจสอบ</strong><ul>{s.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
        )}
      </section>

      <section className="system-card plan-stages">
        <div className="list-heading">
          <div><p className="card-label">M-I-A-P STAGES</p><h2>ขั้นการสอนตามแผน</h2></div>
          {editable && !draft && <button type="button" className="solid-link" onClick={() => { setDraft(toDraft(plan)); setMessage(null); }}>ตรวจ / แก้ไขขั้นการสอน</button>}
        </div>
        {message && <p className={`form-message ${message.error ? "is-error" : ""}`} role={message.error ? "alert" : "status"}>{message.text}</p>}

        {!draft ? (
          <div className="stage-list">
            {CODES.map((code) => {
              const st = s.stages.find((x) => x.code === code);
              return (
                <article key={code} className={`stage-item ${st ? "" : "is-missing"}`}>
                  <span className="stage-code">{code}</span>
                  <div><small>{STAGE_INFO[code]}</small><p>{st ? st.content || "—" : "ไม่พบขั้นนี้ในแผน"}</p></div>
                  <strong>{st?.minutes != null ? `${st.minutes} นาที` : "—"}</strong>
                </article>
              );
            })}
            <dl className="plan-extra">
              <div><dt>จุดประสงค์การเรียนรู้</dt><dd>{s.objectives || "—"}</dd></div>
              <div><dt>การวัดและประเมินผล</dt><dd>{s.assessment || "—"}</dd></div>
            </dl>
          </div>
        ) : (
          <form className="stage-editor" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="form-row">
              <label>ชื่อเรื่อง<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={200} /></label>
              <label>เวลาทั้งคาบ (นาที)<input type="number" min={1} max={600} value={draft.duration} onChange={(e) => setDraft({ ...draft, duration: e.target.value })} required /></label>
            </div>
            {CODES.map((code) => (
              <fieldset key={code} className={stageField(code).on ? "" : "is-off"}>
                <legend>
                  <label><input type="checkbox" checked={stageField(code).on} onChange={(e) => setStage(code, { on: e.target.checked })} /> {code} · {STAGE_INFO[code]}</label>
                </legend>
                {stageField(code).on && <>
                  <textarea rows={3} value={stageField(code).content} onChange={(e) => setStage(code, { content: e.target.value })} placeholder="กิจกรรมในขั้นนี้" maxLength={4000} />
                  <label className="minutes-field">นาที<input type="number" min={0} max={600} step="any" value={stageField(code).minutes} onChange={(e) => setStage(code, { minutes: e.target.value })} /></label>
                </>}
              </fieldset>
            ))}
            <label>จุดประสงค์การเรียนรู้<textarea rows={2} value={draft.objectives} onChange={(e) => setDraft({ ...draft, objectives: e.target.value })} maxLength={4000} /></label>
            <label>การวัดและประเมินผล<textarea rows={2} value={draft.assessment} onChange={(e) => setDraft({ ...draft, assessment: e.target.value })} maxLength={4000} /></label>
            <div className="editor-actions">
              <button type="button" onClick={() => setDraft(null)}>ยกเลิก</button>
              <button className="analyze-button" type="submit" disabled={saving}>{saving ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}</button>
            </div>
          </form>
        )}
      </section>

      <section className="system-card plan-versions">
        <p className="card-label">FILE VERSIONS</p>
        <h2>ไฟล์ที่อัปโหลด</h2>
        {[...plan.versions].reverse().map((v) => (
          <div key={v.id} className="version-row">
            <span>v{v.version_no}</span>
            <div><strong>{v.original_filename}</strong><small>{v.file_format.toUpperCase()} · {(v.file_size / 1024).toFixed(0)} KB · {thaiDate(v.created_at)}</small></div>
            <a href={`/api/v1/lesson-plans/${plan.id}/versions/${v.version_no}/file`}>ดาวน์โหลด ↓</a>
          </div>
        ))}
      </section>
    </>
  );
}
