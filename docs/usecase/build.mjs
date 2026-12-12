// Builds the UML use case diagram as one SVG (black on white, for the thesis book).
// usage (from the repo root):  ARC=-0.3 SHIFT=100 node docs/usecase/build.mjs docs/usecase/use-case-diagram.svg
// then PNG: chrome --headless=new --force-device-scale-factor=2 --window-size=1640,1280 --screenshot=<png> file:///<svg>
import { writeFileSync } from "node:fs";

const W = 1640, H = 1280;
const ARC = Number(process.env.ARC ?? -0.3); // use cases bend away from their actor so lines never cut through a neighbour
const FONT = "Tahoma, 'TH Sarabun New', Sarabun, sans-serif";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// columns inside the system boundary
const SHIFT = Number(process.env.SHIFT ?? 100);
const COL = { student: 390 + SHIFT, middle: 760, staff: 1080 - SHIFT };
const RX = { student: 128, middle: 100, staff: 128 };
const PIVOT = { student: [110, 520, 1], staff: [1530, 520, -1], admin: [1530, 1000, -1] };
const RY = 30;

const uc = {};
const add = (id, col, y, lines, pivot) => {
  const p = PIVOT[pivot ?? col];
  const x = p ? COL[col] + p[2] * ARC * Math.abs(y - p[1]) : COL[col];
  uc[id] = { id, x, y, rx: RX[col], ry: RY, lines };
};

add("UC01", "middle", 160, ["เข้าสู่ระบบ", "(บัญชีระบบ / SSO)"]);
add("UC02", "middle", 240, ["เปลี่ยนรหัสผ่าน"]);
add("UC04", "middle", 330, ["สกัดขั้นตอนการสอน", "M-I-A-P จากแผน"]);
add("UC07", "middle", 880, ["ถอดเสียงการสอน", "(ASR)"]);
uc.UC07.x = 430;
add("UC08", "middle", 880, ["วิเคราะห์การสอน", "เทียบกับแผน (LLM)"]);

add("UC03", "student", 290, ["อัปโหลดแผนการสอน", "(DOCX / PDF)"]);
add("UC05", "student", 380, ["ดูและจัดการ", "เวอร์ชันแผนการสอน"]);
add("UC10", "student", 470, ["ดูผลการประเมิน", "(คะแนนแยกรายกรรมการ)"]);
add("UC11", "student", 560, ["ดูแดชบอร์ด", "พัฒนาการของตนเอง"]);
add("UC09", "student", 650, ["ดูผลวิเคราะห์การซ้อมสอน", "(ถอดเสียง / จุดที่ต้องปรับ)"]);
add("UC06", "student", 740, ["ส่งคลิปการซ้อมสอน", "(ลิงก์ YouTube / ไฟล์เสียง)"]);

add("UC12", "staff", 270, ["นำเข้ารายชื่อนักศึกษา", "จากไฟล์ Excel"]);
add("UC13", "staff", 350, ["จัดกลุ่มและกำหนด", "อาจารย์ประจำกลุ่ม"]);
add("UC14", "staff", 430, ["บันทึก Feedback", "การซ้อมสอนรายสัปดาห์"]);
add("UC15", "staff", 510, ["กำหนดกรรมการสอบ", "และคู่สอบปลายภาค"]);
add("UC16", "staff", 590, ["ประเมินสอบกลางภาค /", "ปลายภาคตามรูบริก"]);
add("UC17", "staff", 670, ["ดูพัฒนาการและ", "Feedback ของนักศึกษา"]);
add("UC18", "staff", 750, ["เปรียบเทียบคะแนน", "ระหว่างกรรมการ"]);

add("UC19", "staff", 850, ["จัดการรายวิชา"], "admin");
add("UC20", "staff", 925, ["จัดการบัญชีผู้ใช้", "(สร้าง / รีเซ็ต / ระงับ)"], "admin");
add("UC21", "staff", 1000, ["จัดการเกณฑ์รูบริก", "และเวอร์ชัน"], "admin");
add("UC22", "staff", 1075, ["ตั้งค่าระบบ AI", "(โมเดล / สถานะ)"], "admin");
add("UC23", "staff", 1150, ["ดูภาพรวมระบบ"], "admin");

// point on the ellipse edge facing (px, py)
function edge(u, px, py) {
  const dx = px - u.x, dy = py - u.y;
  const s = 1 / Math.sqrt((dx / u.rx) ** 2 + (dy / u.ry) ** 2);
  return [u.x + dx * s, u.y + dy * s];
}
const r = (n) => Math.round(n * 10) / 10;

const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Use Case Diagram ของระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน: ผู้ใช้งาน 3 บทบาท (นักศึกษา อาจารย์ ผู้ดูแลระบบ) กับ 23 ฟังก์ชัน และระบบภายนอก 3 ระบบ" font-family="${FONT}">`);
out.push(`<defs>
<marker id="open" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M1 1 L11 6 L1 11" fill="none" stroke="#000" stroke-width="1.4"/></marker>
<marker id="gen" viewBox="0 0 20 20" refX="19" refY="10" markerWidth="18" markerHeight="18" orient="auto-start-reverse"><path d="M1 1 L19 10 L1 19 Z" fill="#fff" stroke="#000" stroke-width="1.4"/></marker>
</defs>`);
out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);

// system boundary
out.push(`<rect x="235" y="60" width="1035" height="1170" fill="none" stroke="#000" stroke-width="1.6"/>`);
out.push(`<text x="250" y="92" font-size="18" font-weight="700" fill="#000">ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน</text>`);

// actors
function actor(x, y, label) {
  out.push(`<g stroke="#000" stroke-width="1.6" fill="none">
<circle cx="${x}" cy="${y - 40}" r="14" fill="#fff"/>
<line x1="${x}" y1="${y - 26}" x2="${x}" y2="${y + 12}"/>
<line x1="${x - 22}" y1="${y - 12}" x2="${x + 22}" y2="${y - 12}"/>
<line x1="${x}" y1="${y + 12}" x2="${x - 18}" y2="${y + 42}"/>
<line x1="${x}" y1="${y + 12}" x2="${x + 18}" y2="${y + 42}"/>
</g>`);
  out.push(`<text x="${x}" y="${y + 64}" font-size="15" font-weight="700" text-anchor="middle" fill="#000">${esc(label)}</text>`);
}
function system(x, y, w, h, lines) {
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="1.4"/>`);
  out.push(`<text x="${x + w / 2}" y="${y + 20}" font-size="12" text-anchor="middle" fill="#000">«ระบบภายนอก»</text>`);
  lines.forEach((t, i) => out.push(`<text x="${x + w / 2}" y="${y + 40 + i * 17}" font-size="14" font-weight="700" text-anchor="middle" fill="#000">${esc(t)}</text>`));
}

const USER = [110, 170], STUDENT = [110, 520], TEACHER = [1530, 520], ADMIN = [1530, 1000];
actor(...USER, "ผู้ใช้งาน");
actor(...STUDENT, "นักศึกษา");
actor(...TEACHER, "อาจารย์");
actor(...ADMIN, "ผู้ดูแลระบบ");

const SSO = { x: 1300, y: 125, w: 170, h: 66, lines: ["KMUTNB SSO"] };
const YT = { x: 20, y: 760, w: 180, h: 66, lines: ["YouTube"] };
const AI = { x: 20, y: 1060, w: 200, h: 100, lines: ["ระบบ AI", "OpenThai ASR", "Typhoon LLM"] };
system(SSO.x, SSO.y, SSO.w, SSO.h, SSO.lines);
system(YT.x, YT.y, YT.w, YT.h, YT.lines);
system(AI.x, AI.y, AI.w, AI.h, AI.lines);

// associations (actor/system -> use case)
const lines = [];
const assoc = (from, id) => {
  const u = uc[id];
  const [ex, ey] = edge(u, from[0], from[1]);
  lines.push(`<line x1="${r(from[0])}" y1="${r(from[1])}" x2="${r(ex)}" y2="${r(ey)}" stroke="#000" stroke-width="1.2"/>`);
};
for (const id of ["UC01", "UC02"]) assoc([USER[0] + 24, USER[1] - 12], id);
for (const id of ["UC03", "UC05", "UC10", "UC11", "UC09", "UC06"]) assoc([STUDENT[0] + 24, STUDENT[1] - 12], id);
for (const id of ["UC12", "UC13", "UC14", "UC15", "UC16", "UC17", "UC18"]) assoc([TEACHER[0] - 24, TEACHER[1] - 12], id);
for (const id of ["UC19", "UC20", "UC21", "UC22", "UC23"]) assoc([ADMIN[0] - 24, ADMIN[1] - 12], id);
assoc([SSO.x, SSO.y + SSO.h / 2], "UC01");
assoc([YT.x + YT.w, YT.y + YT.h / 2 - 10], "UC06");
assoc([AI.x + AI.w, AI.y + 20], "UC07");
assoc([AI.x + AI.w, AI.y + 50], "UC08");

// «include» (dashed, open arrow to the included use case)
const include = (fromId, toId, dx = 0, dy = -8) => {
  const a = uc[fromId], b = uc[toId];
  const [x1, y1] = edge(a, b.x, b.y), [x2, y2] = edge(b, a.x, a.y);
  lines.push(`<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="#000" stroke-width="1.2" stroke-dasharray="7 5" marker-end="url(#open)"/>`);
  lines.push(`<text x="${r((x1 + x2) / 2 + dx)}" y="${r((y1 + y2) / 2 + dy)}" font-size="12" text-anchor="middle" fill="#000">«include»</text>`);
};
include("UC03", "UC04", 0, -10);
include("UC06", "UC07", -36, 0);
include("UC06", "UC08", 30, -10);

// generalization: student -> user, teacher -> user (routed over the top), admin -> teacher
lines.push(`<line x1="${STUDENT[0]}" y1="${STUDENT[1] - 56}" x2="${USER[0]}" y2="${USER[1] + 72}" stroke="#000" stroke-width="1.2" marker-end="url(#gen)"/>`);
lines.push(`<polyline points="${TEACHER[0]},${TEACHER[1] - 56} ${TEACHER[0]},30 ${USER[0]},30 ${USER[0]},${USER[1] - 56}" fill="none" stroke="#000" stroke-width="1.2" marker-end="url(#gen)"/>`);
lines.push(`<line x1="${ADMIN[0]}" y1="${ADMIN[1] - 56}" x2="${TEACHER[0]}" y2="${TEACHER[1] + 72}" stroke="#000" stroke-width="1.2" marker-end="url(#gen)"/>`);

out.push(...lines);

// use cases drawn last so lines end cleanly at their edges
for (const u of Object.values(uc)) {
  out.push(`<ellipse cx="${u.x}" cy="${u.y}" rx="${u.rx}" ry="${u.ry}" fill="#fff" stroke="#000" stroke-width="1.4"/>`);
  const n = u.lines.length;
  u.lines.forEach((t, i) => {
    const y = u.y + (i - (n - 1) / 2) * 17 + 5;
    out.push(`<text x="${u.x}" y="${r(y)}" font-size="${i === 0 ? 14 : 12.5}" text-anchor="middle" fill="#000">${esc(t)}</text>`);
  });
}
out.push(`</svg>`);
// every association / include segment must not enter any other use case
const segs = [...lines.join("\n").matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
let bad = 0;
const near = (u, x, y) => ((x - u.x) / (u.rx + 4)) ** 2 + ((y - u.y) / (u.ry + 4)) ** 2 <= 1;
for (const [x1, y1, x2, y2] of segs) for (const u of Object.values(uc)) {
  if (near(u, x1, y1) || near(u, x2, y2)) continue; // the segment's own end

  for (let t = 0.02; t < 0.98; t += 0.01) {
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    if (((x - u.x) / (u.rx + 2)) ** 2 + ((y - u.y) / (u.ry + 2)) ** 2 < 1) { console.log("crosses", u.id, [x1, y1, x2, y2].join(",")); bad++; break; }
  }
}
console.log("crossings:", bad);
writeFileSync(process.argv[2], out.join("\n"), "utf8");
console.log("use cases:", Object.keys(uc).length);
