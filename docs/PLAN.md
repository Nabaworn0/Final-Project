# แผนพัฒนาระบบ (ฉบับสร้างใหม่)

อัปเดต 8 ธ.ค. 2569 · ยึดตาม Proposal และแบบประเมินความก้าวหน้า 25/50/75/100%

> ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน ภาควิชาคอมพิวเตอร์ศึกษา คณะครุศาสตร์อุตสาหกรรม มจพ.
> ผู้พัฒนาระบบ: ณบวร ลิ้มวัฒนะ · ทำเล่ม: จิดาภา สุขาภิรมย์ · ที่ปรึกษา: ดร. สมคิด แซ่หลี
> GitHub: https://github.com/Nabaworn0/Final-Project (ถามก่อน push ทุกครั้ง)

---

## 1. ข้อตกลงที่ตัดสินแล้ว

| เรื่อง | ข้อสรุป |
| --- | --- |
| Stack | Next.js + TypeScript + Tailwind + shadcn/ui · FastAPI (Python) · PostgreSQL · Redis + Celery · WhisperX · LLM ผ่าน Ollama · YouTube IFrame Player API |
| โครงสร้าง repo | `frontend/` (เขียนใหม่) + `backend/` + `docker-compose.yml` |
| หน้าจอเดิม | เก็บที่ `reference/prototype-ui/` ไว้ดูหน้าตาเท่านั้น ไม่ build |
| ไฟล์แผนการสอน | รับ DOCX และ PDF |
| คลิป | ลิงก์ YouTube (public/unlisted) ดึงเสียงด้วย yt-dlp · ถ้าดึงไม่ได้ให้อัปโหลดไฟล์เสียงแทน |
| Login | login ภายในก่อน → KMUTNB SSO (OAuth 2.0) เมื่อได้สิทธิ์ |
| รูบริก | เก็บเป็นข้อมูลในฐานข้อมูล (ไม่ฝังในโค้ด) รอแบบประเมินจริงจากรายวิชา |
| ผล AI | เป็นข้อมูลประกอบเท่านั้น อาจารย์เป็นผู้ยืนยันผลการประเมิน (ขอบเขต 1.4.2) |
| ลำดับงาน | แกนการประเมิน + แดชบอร์ดก่อน แล้วค่อยต่อ AI |
| Git | ทำงานบน branch แยก · commit บ่อย · push เมื่อผู้ใช้สั่ง |

## 2. ผลการทดลองที่ใช้ตัดสินใจ

- **Backend + PostgreSQL:** เทสต์ผ่าน 9/9 (`docs/results/backend-pytest-2026-12-08.txt`)
- **WhisperX ภาษาไทย** (`docs/results/whisperx-thai-2026-12-08.md`): medium แม่นกว่า small ชัดเจน
  RTF ≈ 2.2 บน CPU โน้ตบุ๊ก (คลิป 50 นาที ≈ 2 ชม.) → ต้องประมวลผลเบื้องหลังด้วย Celery และใช้เครื่องที่มี GPU ตอนใช้งานจริง
  บนเครื่อง RAM 8 GB ต้องใช้ `batch_size = 1`
- **LLM (ยังไม่ทดลอง):** แนะนำ Qwen2.5 7B Instruct หรือ Typhoon 2 (4-bit) ผ่าน Ollama · โน้ตบุ๊กใช้รุ่น 3B ทดสอบ
  เหตุผล: ข้อมูลนักศึกษาไม่ออกนอกเครื่อง, ไม่มีค่าใช้จ่าย, ตรง Proposal

## 3. สถาปัตยกรรม

```
[เบราว์เซอร์]──Next.js (frontend, :3000)──REST /api/v1──FastAPI (backend, :8000)──PostgreSQL
                     │                                         │
          YouTube IFrame Player                    Celery worker ◄── Redis (คิวงาน)
                                                     ├─ yt-dlp → ไฟล์เสียง
                                                     ├─ WhisperX → ข้อความ + เวลา
                                                     └─ Ollama (LLM) → ผลเทียบแผน vs คำพูด
```

### โครงสร้างโฟลเดอร์เป้าหมาย

```
backend/
  app/
    routers/      auth, users, courses, lesson_plans, sessions, rubrics, evaluations, analysis, dashboard
    services/     extraction, miap_mapping, storage, youtube, transcription, llm_compare
    tasks/        งาน Celery (ดึงเสียง, ถอดเสียง, วิเคราะห์)
    models.py  schemas.py  auth.py  config.py  db.py  main.py
  alembic/versions/
  tests/
frontend/
  app/            (login), student/*, instructor/*
  components/ui/  shadcn/ui
  components/     ส่วนที่ใช้ร่วม เช่น app-shell, video-timeline, rubric-form
  lib/api.ts      ตัวเรียก FastAPI (ชนิดข้อมูลสร้างจาก OpenAPI)
docs/  experiments/  reference/prototype-ui/
docker-compose.yml   db, redis, api, worker, (ollama), frontend
```

## 4. ฐานข้อมูล (PostgreSQL)

| ตาราง | หน้าที่ | สถานะ |
| --- | --- | --- |
| `users` | ผู้ใช้ + บทบาท (student / instructor / admin), รองรับ SSO | ✅ มีแล้ว |
| `lesson_plans`, `lesson_plan_versions` | แผนการสอน + ทุกเวอร์ชัน + JSON แบบ MIAP | ✅ มีแล้ว |
| `courses`, `course_members` | รายวิชา ภาคเรียน และสมาชิก | ⬜ |
| `teaching_sessions` | การฝึกสอนแต่ละครั้ง: นักศึกษา, แผน (เวอร์ชัน), ลิงก์ YouTube, ประเภท weekly/midterm/final, สัปดาห์ | ⬜ |
| `rubrics`, `rubric_criteria`, `rubric_levels` | เกณฑ์รูบริกเป็นข้อมูล มีเวอร์ชัน | ⬜ |
| `evaluations`, `evaluation_scores` | ผลประเมิน 1 แถวต่อ (ครั้งฝึกสอน × ผู้ประเมิน) + คะแนนรายเกณฑ์ + ข้อเสนอแนะ → รองรับหลายผู้ประเมิน (1.3.3) | ⬜ |
| `analysis_jobs` | สถานะงานเบื้องหลัง (queued/running/done/failed) + ความคืบหน้า % | ⬜ |
| `transcripts` | ข้อความถอดเสียงรายช่วง พร้อมเวลาเริ่ม/จบ | ⬜ |
| `alignment_results` | ผลเทียบแต่ละขั้น MIAP กับช่วงเวลาในคลิป + เหตุผลจาก LLM | ⬜ |

## 5. API (prefix `/api/v1`)

| กลุ่ม | Endpoint หลัก | สถานะ |
| --- | --- | --- |
| health | `GET /health` | ✅ |
| auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` (+ SSO callback ภายหลัง) | ⬜ |
| lesson plans | `POST /lesson-plans`, `POST /lesson-plans/{id}/versions`, `GET /lesson-plans`, `GET /lesson-plans/{id}`, `.../versions/{n}/text`, `.../versions/{n}/file` | ✅ |
| courses | `GET/POST /courses`, `GET /courses/{id}/members`, นำเข้ารายชื่อจาก Excel | ⬜ |
| teaching sessions | `POST /sessions` (ลิงก์ YouTube + แผน), `GET /sessions`, `GET /sessions/{id}` | ⬜ |
| rubrics | `GET /rubrics`, `POST /rubrics` (อาจารย์/แอดมิน) | ⬜ |
| evaluations | `POST /sessions/{id}/evaluations`, `PUT /evaluations/{id}`, `POST /evaluations/{id}/confirm` | ⬜ |
| analysis | `POST /sessions/{id}/analysis`, `GET /analysis-jobs/{id}` (สถานะ real-time ผ่าน SSE), `GET /sessions/{id}/transcript`, `GET /sessions/{id}/alignment` | ⬜ |
| dashboard | `GET /students/{id}/progress`, `GET /courses/{id}/evaluator-comparison` | ⬜ |

## 6. หน้าจอ frontend (เขียนใหม่)

| บทบาท | หน้า | ขอบเขต |
| --- | --- | --- |
| ทุกคน | เข้าสู่ระบบ | 1.5.4 |
| นักศึกษา | แดชบอร์ดพัฒนาการ (กราฟคะแนนตามเวลา) | 1.2.4 |
| นักศึกษา | แผนการสอน: รายการ / อัปโหลด DOCX-PDF / ดู JSON MIAP | 1.2.1, 1.2.5 |
| นักศึกษา | การฝึกสอน: เพิ่มลิงก์ YouTube + เลือกแผน / รายการ | 1.2.1 |
| นักศึกษา | ผลวิเคราะห์: วิดีโอ + แถบไทม์ไลน์สี MIAP ซิงค์เวลา + ข้อความถอดเสียง | 1.2.2 |
| นักศึกษา | ผลประเมิน: คะแนนรายเกณฑ์ + ข้อเสนอแนะ ย้อนหลัง | 1.2.3 |
| อาจารย์ | รายชื่อนักศึกษา / รายวิชา / นำเข้า Excel | 1.3.1 |
| อาจารย์ | ประเมินตามรูบริก: รายสัปดาห์ / กลางภาค / ปลายภาค (ดูวิดีโอและผล AI ข้างกัน) | 1.3.2–1.3.4 |
| อาจารย์ | แดชบอร์ดพัฒนาการนักศึกษา | 1.3.5 |
| อาจารย์ | เปรียบเทียบคะแนนระหว่างผู้ประเมิน | 1.3.6 |

หน้าตา ข้อความภาษาไทย และโทนสี อ้างอิงจาก `reference/prototype-ui/`

## 7. แผนงานตามรอบรายงาน

### รอบ 25% — ส่ง 14 ธ.ค. 2569

| หัวข้อในแบบประเมิน | งาน | สถานะ |
| --- | --- | --- |
| ศึกษาเทคโนโลยี | เอกสารสรุป Next.js, FastAPI, PostgreSQL, Redis, Celery, Ollama | ⬜ |
| วิเคราะห์กระบวนการวัดผล | คุยอาจารย์ + ขอแบบประเมินจริง | ⬜ (ผู้ใช้) |
| ความต้องการ / ฟังก์ชัน / Use Case | เอกสารแผน (Claude Doc) + ข้อ 6 ด้านบน | ✅ |
| ออกแบบหน้าจอ | ภาพจากต้นแบบ + **mockup หน้าผลวิเคราะห์ + ไทม์ไลน์วิดีโอ** | 🟡 |
| RBAC | เอกสารแผน + ใช้จริงใน API แผนการสอน | ✅ |
| MIAP + รูบริก | โครง MIAP ✅ · รูบริกรอเกณฑ์จริง | 🟡 |
| RESTful API | ข้อ 5 + Swagger `/docs` (จับภาพหน้าจอ) | ✅ |
| รับ DOCX/PDF + JSON | โค้ด + schema | ✅ |
| ออกแบบการเทียบด้วย LLM | **prompt + JSON schema ผลลัพธ์** | ⬜ |
| แสดงผลเชื่อมเวลาวิดีโอ | mockup (รวมกับหน้าผลวิเคราะห์) | ⬜ |
| FastAPI + PostgreSQL | เขียนและทดสอบแล้ว | ✅ |
| ทดสอบ API / DB / WhisperX | ผลใน `docs/results/` | ✅ |
| บทที่ 1–2 | จิดาภา | ❓ |

### รอบ 50% — ประมาณ 3 ม.ค. 2570

1. **frontend ใหม่:** สร้าง Next.js + shadcn/ui, app shell สองบทบาท, หน้า login, ตัวเรียก API
2. **Auth + RBAC:** login ภายในแบบ session cookie (ใน FastAPI) → เชื่อม KMUTNB SSO (OAuth 2.0) ถ้าได้สิทธิ์
3. **แผนการสอน:** หน้าจอรายการ / อัปโหลด / ดูผลสกัด เชื่อม API ที่มีอยู่
4. **ระบบประเมิน:** ตาราง rubrics/evaluations, API, ฟอร์มประเมิน weekly / midterm / final, หลายผู้ประเมิน
5. **ประมวลผลเบื้องหลัง:** Celery worker ใน docker-compose, งานดึงเสียง → WhisperX → บันทึก transcript, สถานะ real-time (SSE)
6. **LLM:** Ollama ใน docker-compose, เทียบ JSON แผนกับ transcript → `alignment_results`
7. **หน้าผลวิเคราะห์:** YouTube IFrame + ไทม์ไลน์สี MIAP ซิงค์เวลา
8. **ทดสอบ:** ถอดเสียง, การวิเคราะห์, frontend↔backend, บันทึกคะแนนรูบริก · บทที่ 3

### รอบ 75% — ประมาณ 24 ม.ค. 2570

แดชบอร์ดพัฒนาการ (นักศึกษา/อาจารย์), เปรียบเทียบผู้ประเมิน, เชื่อมทุกส่วน, deploy บนเครื่องแม่ข่ายของภาค, ทดสอบรวม + SSO + สิทธิ์ · บทที่ 4

### รอบ 100% — มี.ค. 2570

ทดลองใช้ (นักศึกษา 30 คน, อาจารย์ 3 คน — ก.พ. 2570), ประเมินคุณภาพโดยผู้เชี่ยวชาญ, ความพึงพอใจ, วิเคราะห์สถิติ, ปรับปรุง, คู่มือ · บทที่ 5

## 8. สภาพแวดล้อมการพัฒนา

- โน้ตบุ๊ก: Ryzen 5 5500U, RAM 8 GB, ไม่มี GPU NVIDIA, Windows 11 Home
- **ทุกอย่างฝั่ง Python รันใน Docker** เพราะ Smart App Control บล็อก DLL ที่ไม่มีลายเซ็น (SQLAlchemy, psycopg, ffmpeg) — ไม่แนะนำให้ปิด
- Docker ใช้ได้แล้ว (แก้โดยเปิด Virtual Machine Platform + รีสตาร์ทจนไม่มีงานติดตั้งค้าง)
- Docker ได้ RAM ~3.5 GB: งาน WhisperX medium ต้องหยุด api/db ชั่วคราว
- งาน AI จริง (WhisperX large, LLM 7B) ควรใช้เครื่องของภาคที่มี GPU

## 9. ความเสี่ยง

| ความเสี่ยง | ทางรับมือ |
| --- | --- |
| ยังไม่ได้แบบประเมินจริง | รูบริกเป็นข้อมูล เปลี่ยนได้โดยไม่แก้โค้ด |
| ยังไม่ได้สิทธิ์ KMUTNB SSO | login ภายในก่อน ออกแบบให้เสียบ SSO ได้ |
| ถอดเสียงไทยยังไม่แม่น / คำซ้ำวน | ลองโมเดลไทย (biodatlab), ตั้งค่าลดการวน, วัด WER/CER, ผล AI เป็นแค่ข้อมูลประกอบ |
| เครื่องช้า / RAM ไม่พอ | งานเบื้องหลัง + เครื่องของภาค / Colab |
| YouTube บล็อกการดึงเสียง | ให้อัปโหลดไฟล์เสียงแทน |
| ทำคนเดียว เวลาจำกัด | ทำแกนประเมิน + แดชบอร์ดก่อน AI |

## 10. ยังรอจากผู้ใช้

- แบบประเมิน (รูบริก) จริงของรายวิชา
- วันส่งรายงาน 50% / 75% ที่แน่นอน
- สิทธิ์ KMUTNB SSO
- สเปกเครื่องของภาค (มี GPU หรือไม่)
- สถานะบทที่ 1–2 จากจิดาภา

## 11. อ้างอิง

- เอกสารแผนฉบับเต็ม (Use Case, RBAC, JSON schema, ฐานข้อมูล, API, ไปป์ไลน์ AI): https://claude.ai/artifact/9ftjcgD4FnfXk93eqxTW2P
- ผลทดลอง: `docs/results/`
