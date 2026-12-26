import type { MyExamRoom } from "@/lib/api";

/** The student's place in the exam group, and once the supervisors call, how far the queue has come. */
export function ExamQueue({ room }: { room: MyExamRoom }) {
  const { order: mine, now_order: now, queue } = room;
  if (mine === null) return <p className="my-queue-none">{room.status === "running" ? "คุณอยู่ท้ายคิว รอผู้คุมสอบเรียก" : "ยังไม่ได้จัดลำดับสอบ"}</p>;
  const ahead = mine - (now ?? 0);
  const running = room.status === "running";
  const says = !running ? "คิวจะเริ่มเมื่อผู้คุมสอบเริ่มสอบ"
    : now === null ? "ผู้คุมสอบยังไม่ได้เรียกคิว"
    : ahead === 0 ? "ถึงคิวของคุณแล้ว"
    : ahead === 1 ? "เตรียมตัว คุณเป็นคิวถัดไป"
    : ahead > 1 ? `รออีก ${ahead - 1} คิว` : "ผ่านคิวของคุณแล้ว";
  return (
    <div className={running && now !== null && (ahead === 0 || ahead === 1) ? "my-queue is-near" : "my-queue"}>
      <div className="my-queue-numbers">
        <div><small>คิวของคุณ</small><strong>{mine}</strong></div>
        {running && <div><small>กำลังสอบ</small><strong>{now ?? "–"}</strong></div>}
        <p aria-live="polite">{says}</p>
      </div>
      <details>
        <summary>ดูคิวทั้งหมด {queue.length} คิว</summary>
        <ol>
          {queue.map((q) => (
            <li key={q.order} className={running && q.order === now ? "is-now" : q.order === mine ? "is-mine" : ""}>
              <b>{q.order}</b><span>{q.names.join(" + ")}</span>
              {running && q.order === now ? <small>กำลังสอบ</small> : q.order === mine && <small>คุณ</small>}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
