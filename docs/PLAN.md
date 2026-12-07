# แผนงานระบบ (ยึด Proposal + แบบประเมินความก้าวหน้า)

อัปเดต 7 ธ.ค. 2569

## ข้อตกลง (จากการถาม-ตอบ 7 ธ.ค. 2569)

| เรื่อง | ข้อสรุป |
| --- | --- |
| โครงสร้าง repo | `frontend/` (Next.js) + `backend/` (FastAPI) + `docker-compose.yml` ที่ root |
| UI ต้นแบบ | สร้าง Next.js ใหม่ (Tailwind + shadcn/ui) แล้วย้ายหน้าเดิมที่ตรงขอบเขตมา |
| ไฟล์แผนการสอน | รับทั้ง DOCX และ PDF (ตามแบบประเมิน 25%/50%) |
| Git | commit ใน `feature/backend-foundation` ยังไม่ push |

## ขอบเขต → ส่วนของระบบ

| ขอบเขต (แบบประเมิน ข้อ 1.x) | ส่วนที่ทำ |
| --- | --- |
| 1.2.1 อัปโหลดแผน + ลิงก์คลิป | `POST /lesson-plans`, `POST /teaching-sessions` (YouTube URL) |
| 1.2.2, 1.3.1, 1.4 ผลวิเคราะห์แผน vs คำพูด | WhisperX → LLM (Ollama) ผ่าน Celery, หน้าผลวิเคราะห์ + YouTube timeline |
| 1.2.3, 1.3.2 คะแนน/รูบริก/ข้อเสนอแนะ | ตาราง `rubrics`, `evaluations`, `evaluation_scores` |
| 1.3.3 ผู้ประเมินหลายคน | evaluation ผูกกับ (นักศึกษา, ครั้ง, ผู้ประเมิน) |
| 1.3.4 รายสัปดาห์/กลางภาค/ปลายภาค | `evaluation.kind = weekly / midterm / final` |
| 1.2.4, 1.3.5 แดชบอร์ดย้อนหลัง | API สรุปคะแนนตามเวลา + หน้า dashboard |
| 1.3.6 เปรียบเทียบผู้ประเมิน | API เทียบคะแนนรายเกณฑ์ระหว่างผู้ประเมิน |
| 1.5.4 KMUTNB SSO | login ภายในก่อน → OAuth 2.0 รอบ 50% |

## งานตามรอบ

### 25% (ส่ง 14 ธ.ค. 2569)
1. จัด repo ใหม่ (รายการด้านล่าง)
2. รัน backend ใน Docker + เทสต์ API/PostgreSQL ผ่าน → ภาพ Swagger + ผลเทสต์
3. ทดลอง WhisperX ภาษาไทยจากเสียงตัวอย่าง (บันทึกเวลา/ความถูกต้อง)
4. เอกสารออกแบบ: สรุปเทคโนโลยี, RESTful API, ขั้นตอน LLM เทียบแผน, mockup ผลวิเคราะห์ + timeline วิดีโอ
5. บทที่ 1–2 (จิดาภา)

### 50% (~3 ม.ค. 2570)
RBAC + login จริง/SSO, WhisperX + Celery + สถานะ real-time, LLM เทียบแผน, หน้าอัปโหลด/ผลวิเคราะห์/YouTube sync, บันทึกคะแนนรูบริก 3 แบบ, เทสต์, บทที่ 3

### 75% (~24 ม.ค. 2570)
แดชบอร์ด, เปรียบเทียบผู้ประเมิน, เชื่อมทุกส่วน, deploy server, ทดสอบรวม, บทที่ 4

### 100% (มี.ค. 2570)
ทดลองใช้ 30 คน + อาจารย์ 3 คน, ประเมินคุณภาพ/ความพึงพอใจ, สถิติ, ปรับปรุง

## การจัด repo

**ย้ายไป `frontend/`** (เขียนใหม่บน Next.js ปกติ): `app/` (หน้า student/instructor/login), `features/`, `public/`, `globals.css`

**ลบ** (ไม่ตรง Proposal / ของปลอม / ขยะ):
- Cloudflare/vinext: `worker/`, `wrangler.local.json`, `vite.config.ts`, `build/`, `.openai/`, `app/chatgpt-auth.ts`
- หลังบ้านปลอม: `app/api/`, `lib/server/`, `db/`, `drizzle/`, `drizzle.config.ts`, `scripts/migrate-courses.mjs`
- port ไป Python แล้ว: `lib/analysis/` และเทสต์ JS ที่เกี่ยว (`tests/*.mjs`)
- ไฟล์ชั่วคราว: `tmp/`, `tsconfig.tsbuildinfo`, `backend/.venv/`
- เอกสารเก่า: `docs/r2-storage-policy.md`, `docs/PROJECT_STRUCTURE.md`, `docs/COURSE_MANAGEMENT.md` (แทนด้วย README ใหม่)

## ยังรอ
- แบบประเมิน (รูบริก) จริงของรายวิชา
- Docker บนเครื่อง (Virtual Machine Platform) หรือเครื่องของภาค
- วันส่ง 50%/75%, สิทธิ์ใช้ KMUTNB SSO
