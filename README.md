# ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน

**CED Teaching Assessment**: ปริญญานิพนธ์ ภาควิชาคอมพิวเตอร์ศึกษา คณะครุศาสตร์อุตสาหกรรม
มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ (มจพ.)

| | |
| --- | --- |
| ผู้จัดทำ | นายณบวร ลิ้มวัฒนะ (พัฒนาระบบ) · นางสาวจิดาภา สุขาภิรมย์ (จัดทำเล่ม) |
| อาจารย์ที่ปรึกษา | ดร. สมคิด แซ่หลี |
| ภาคเรียน | 1/2569 |

ระบบช่วยรายวิชาฝึกปฏิบัติการสอน ตั้งแต่นักศึกษาอัปโหลดแผนการสอนและซ้อมสอนกับ AI
ไปจนถึงอาจารย์ให้ Feedback รายสัปดาห์ และกรรมการประเมินการสอบกลางภาค/ปลายภาคตามแบบประเมินของภาควิชา
ผลจาก AI เป็นข้อมูลประกอบให้นักศึกษาฝึกเท่านั้น คะแนนจริงมาจากอาจารย์และกรรมการ

---

## ความสามารถของระบบ

### นักศึกษา
- **แผนการสอน**: อัปโหลด DOCX/PDF ระบบสกัดเป็น JSON ตามขั้น **M-I-A-P** (Motivation, Information, Application, Progress) ตรวจและแก้ผลสกัดได้ เก็บทุกเวอร์ชัน
- **ซ้อมสอนกับ AI**: ส่งลิงก์ YouTube หรือไฟล์เสียง ระบบถอดเสียงภาษาไทย แล้วให้ LLM เทียบกับแผนรายขั้น
- **ผลวิเคราะห์**: เล่นวิดีโอผ่าน YouTube IFrame Player API ซิงค์กับแถบสีไทม์ไลน์ M-I-A-P และข้อความถอดเสียง (กดเพื่อกระโดดไปเวลานั้นได้) คลิปและผลวิเคราะห์เจ้าของเห็นคนเดียว
- **ผลการประเมิน**: คะแนนจากกรรมการแต่ละคนพร้อมค่าเฉลี่ย ดูรายข้อย่อยและความคิดเห็นได้ และอ่าน Feedback รายสัปดาห์
- **Dashboard**: กราฟคะแนนรายจุดประเมิน กลางภาคเทียบปลายภาค และจุดที่ควรพัฒนา

### อาจารย์
- **ห้องเรียน**: รายวิชา ชั้นเรียน กลุ่ม และอาจารย์ประจำกลุ่ม นำเข้ารายชื่อจาก Excel ได้ และระบบสร้างบัญชีนักศึกษาให้
- **ซ้อมสอนรายสัปดาห์**: อาจารย์ประจำกลุ่มเขียน Feedback รายสัปดาห์ (ไม่มีคะแนน)
- **สอบกลางภาค / ปลายภาค**:
  - กำหนดกรรมการสอบของแต่ละกลุ่ม ซึ่งต้องไม่ใช่อาจารย์ประจำกลุ่ม
  - กรรมการแต่ละคนประเมินด้วยแบบประเมินของภาควิชา (12 ข้อ 65 ข้อย่อย 100 คะแนน) บันทึกร่างได้ และนักศึกษาเห็นผลหลังกรรมการกดส่ง
  - ปลายภาคสอนเป็นคู่ อาจารย์บันทึกหมายเลขคู่
- **พัฒนาการและ Feedback**: ภาพรวมทุกกลุ่มในรายวิชา คะแนนเฉลี่ยรายจุดประเมิน และความคืบหน้าการส่งผล
- **เปรียบเทียบกรรมการ**: เทียบคะแนนที่กรรมการแต่ละคนให้นักศึกษาคนเดียวกัน ระบบเตือนเมื่อคะแนนต่างกันตั้งแต่ 10 คะแนน และแสดงแนวโน้มการให้คะแนนของกรรมการแต่ละคน

### ผู้ดูแลระบบ
- จัดการรายวิชา บัญชีอาจารย์ และบัญชีนักศึกษา (รีเซ็ตรหัสผ่าน, ระงับบัญชี) และดูภาพรวมระบบ
- **เกณฑ์รูบริก**: ดูแบบประเมินทุกรุ่น คัดลอกเป็นรุ่นใหม่แล้วแก้ (ชื่อข้อ, คะแนนเต็ม, เพิ่ม/ลบข้อย่อย, รวมต้องเป็น 100) แล้วเปิดใช้ การประเมินที่เริ่มไปแล้วยังใช้รุ่นเดิม
- **ตั้งค่า AI**: สถานะ Ollama, worker และคิวงานวิเคราะห์ เลือกโมเดล LLM จากที่ติดตั้ง และกำหนดความยาวคลิปสูงสุด

### ความปลอดภัย
- เข้าสู่ระบบด้วย session cookie เก็บเฉพาะ hash ของ token และรหัสผ่านแบบ PBKDF2
- แยกสิทธิ์ตามบทบาท (RBAC: student / instructor / admin) และบังคับเปลี่ยนรหัสผ่านครั้งแรก
- ออกแบบให้เชื่อม KMUTNB SSO (OAuth 2.0) ภายหลังได้

---

## สถาปัตยกรรม

```
เบราว์เซอร์ ── Next.js (frontend :3000) ── REST /api/v1 ── FastAPI (backend :8000) ── PostgreSQL 17
                    │                                            │
         YouTube IFrame Player API                  Celery worker ◄── Redis (คิวงาน)
                                                      ├─ yt-dlp → ไฟล์เสียง (หรือไฟล์ที่อัปโหลด)
                                                      ├─ OpenThai2.1 ASR Edge → ข้อความ + เวลา
                                                      └─ Ollama: Typhoon2.5-Qwen3-4B → ผลเทียบแผนรายขั้น
```

| ส่วน | เทคโนโลยี |
| --- | --- |
| Frontend | Next.js 16, React, TypeScript, Tailwind CSS |
| Backend | Python FastAPI, SQLAlchemy 2, Alembic, Pydantic |
| ฐานข้อมูล | PostgreSQL 17 (JSONB สำหรับแผนการสอน ผลถอดเสียง และผลวิเคราะห์) |
| งานเบื้องหลัง | Redis + Celery |
| ถอดเสียง (ASR) | OpenThai2.1 ASR Edge (ONNX, CPU, ใช้ RAM < 1 GB) |
| LLM | `scb10x/typhoon2.5-qwen3-4b` ผ่าน Ollama รันในเครื่อง ข้อมูลไม่ออกนอกระบบ |
| คลิป | YouTube (ดึงเสียงด้วย yt-dlp) หรืออัปโหลดไฟล์เสียง |

เหตุผลที่เลือกโมเดลมีผลทดลองอยู่ใน [`docs/results/`](docs/results/)
ฐานข้อมูลดูได้จาก [ER Diagram](docs/database/er-diagram.md)

---

## โครงสร้างโปรเจกต์

```
backend/
  app/
    routers/       auth, users, courses, lesson_plans, teaching_sessions, evaluations, dashboard, admin
    services/      extraction, miap_mapping, roster_import, youtube, asr, llm, pipeline, storage, runtime_settings
    models.py  schemas.py  rubric_data.py  worker.py  main.py
  alembic/versions/  migration 0001–0009
  scripts/seed_dev.py  บัญชีทดสอบสำหรับเครื่องพัฒนา
  tests/             pytest
frontend/
  app/               login, student/*, instructor/*, admin/*
  components/        workspace-shell, youtube-player, criteria-chart ฯลฯ
  lib/api.ts         ตัวเรียก API และชนิดข้อมูล
docs/
  PLAN.md            แผนงานและสถานะ
  database/          ER Diagram
  results/           ผลการทดลอง (ASR, LLM, backend)
experiments/         ชุดทดลองเลือกโมเดล (WhisperX, OpenThai ASR, LLM)
reference/prototype-ui/  หน้าจอต้นแบบเดิม (อ้างอิงหน้าตาเท่านั้น ไม่ได้ build)
docker-compose.yml   db, redis, api, worker, ollama
```

---

## การติดตั้งและรัน (เครื่องพัฒนา)

**ต้องมี**: Docker Desktop และ Node.js 20 ขึ้นไป (Windows ควรให้ Docker ใช้ RAM อย่างน้อย 5 GB
โดยตั้งใน `%USERPROFILE%\.wslconfig` ว่า `[wsl2] memory=5GB`)

```bash
# 1) backend: PostgreSQL, Redis, API, worker, Ollama
docker compose up -d --build
#    API จะรัน migration และสร้างบัญชีทดสอบให้อัตโนมัติ

# 2) ดาวน์โหลด LLM ครั้งแรก (~2.5 GB)
docker compose exec ollama ollama pull scb10x/typhoon2.5-qwen3-4b

# 3) frontend
npm install
npm run dev          # http://localhost:3000
```

- เอกสาร API (Swagger): http://localhost:8000/docs
- ตรวจสถานะ: http://localhost:8000/api/v1/health
- ดู log งานเบื้องหลัง: `docker compose logs -f worker`
- โมเดลถอดเสียง (~260 MB) ดาวน์โหลดเองตอนวิเคราะห์ครั้งแรก เก็บใน volume `models`

### บัญชีทดสอบ (เฉพาะเครื่องพัฒนา)

| บทบาท | อีเมล | รหัสผ่าน |
| --- | --- | --- |
| ผู้ดูแลระบบ | `admin@email.kmutnb.ac.th` | `password1234` |
| อาจารย์ | `instructor@email.kmutnb.ac.th` | `password1234` |
| นักศึกษา | `student@email.kmutnb.ac.th` | `password1234` |

บัญชีเหล่านี้สร้างโดย `backend/scripts/seed_dev.py` ห้ามใช้บนเซิร์ฟเวอร์จริง

เบราว์เซอร์จำการเข้าสู่ระบบได้ 1 บัญชีต่อ 1 ที่อยู่ ถ้าเข้าบัญชีใหม่ในอีกแท็บ แท็บเดิมจะกลายเป็นบัญชีใหม่ด้วย
ถ้าจะเปิดหลายบทบาทพร้อมกัน ให้ใช้คนละที่อยู่ เช่น ผู้ดูแล `http://localhost:3000`,
อาจารย์ `http://127.0.0.1:3000`, นักศึกษา `http://127.0.0.2:3000`
บัญชีนักศึกษาจริงสร้างจากการนำเข้ารายชื่อ Excel โดยอีเมลคือ `s<รหัส 13 หลัก>@email.kmutnb.ac.th`
รหัสผ่านแรกคือรหัสนักศึกษา และระบบบังคับให้เปลี่ยนเมื่อเข้าครั้งแรก

### สำรองและย้ายข้อมูลไปเครื่องอื่น

ข้อมูลของระบบมี 2 ส่วน คือฐานข้อมูล PostgreSQL และไฟล์ที่อัปโหลด (แผนการสอน, ไฟล์เสียง)
คำสั่งด้านล่างเก็บทั้งสองส่วนเป็นไฟล์เดียวในโฟลเดอร์ `backups/` ใช้ได้ทั้ง Windows และ Linux
เพราะรันอยู่ใน container (`scripts/data.sh`) โมเดล AI ไม่ได้รวมอยู่ในไฟล์ เครื่องใหม่จะดาวน์โหลดเอง

```bash
# สำรองข้อมูล -> backups/ced-YYYYMMDD-HHMMSS.tar.gz
docker compose run --rm data backup
docker compose run --rm data list            # ดูไฟล์ที่มี

# กู้ข้อมูล (บนเครื่องใหม่: clone repo, docker compose up -d, แล้วคัดลอกไฟล์ไปไว้ใน backups/)
docker compose stop api worker
docker compose run --rm data restore ced-YYYYMMDD-HHMMSS.tar.gz
docker compose up -d
```

- **restore จะแทนที่ข้อมูลทั้งหมดของเครื่องนั้น** ก่อนแทนที่ สคริปต์จะสำรองข้อมูลเดิมไว้เป็น
  `backups/before-restore-*.tar.gz` ให้อัตโนมัติ และจะไม่ทำงานถ้า api/worker ยังเปิดอยู่
- ไฟล์ backup ที่มาจากระบบเวอร์ชันเก่าใช้ได้ เมื่อ `docker compose up -d` API จะอัปเดตโครงสร้างฐานข้อมูลให้
- ไฟล์ใน `backups/` มีข้อมูลนักศึกษาจริง: git ไม่เก็บโฟลเดอร์นี้ (อยู่ใน `.gitignore`)
  ห้ามส่งต่อหรืออัปโหลดขึ้นที่สาธารณะ ใช้ USB หรือไดรฟ์ของภาควิชาในการย้าย

### ใช้โน้ตบุ๊กแก้โค้ด โดยให้อีกเครื่องรัน Docker

เครื่องหลักรัน Docker (ฐานข้อมูล, API, worker, AI) ส่วนโน้ตบุ๊กติดตั้งแค่ Git, Node.js และ VS Code
แล้วรันเฉพาะหน้าเว็บ โดยให้หน้าเว็บไปเรียก API ของเครื่องหลัก ทั้งสองเครื่องต้องอยู่ Wi-Fi / LAN เดียวกัน

**เครื่องหลัก:** เปิด Docker ทิ้งไว้ (`docker compose up -d`) แล้วดู IP ของเครื่องด้วย `ipconfig`
(บรรทัด IPv4 ของ Wi-Fi เช่น `192.168.50.28`) — `docker-compose.yml` เปิดให้วง LAN เข้าได้เฉพาะ API (พอร์ต 8000)
ฐานข้อมูล, Redis และ Ollama เข้าได้จากเครื่องหลักเท่านั้น

**โน้ตบุ๊ก (PowerShell):**

```powershell
git clone https://github.com/Nabaworn0/Final-Project.git
cd Final-Project\frontend
npm install
$env:API_URL = "http://192.168.50.28:8000"   # IP ของเครื่องหลัก
npm run dev                                  # เปิด http://localhost:3000
```

- แก้หน้าเว็บ (`frontend/`) เห็นผลทันทีบนโน้ตบุ๊ก โดยใช้ข้อมูลในฐานข้อมูลของเครื่องหลัก
- แก้ backend (`backend/`) แล้ว `git push` จากโน้ตบุ๊ก จากนั้น `git pull` บนเครื่องหลัก API จะโหลดโค้ดใหม่เอง
  (ถ้าแก้ `requirements.txt` หรือไฟล์ migration ให้รัน `docker compose up -d --build` บนเครื่องหลัก)
- IP ของเครื่องหลักอาจเปลี่ยนเมื่อต่อ Wi-Fi ใหม่ ถ้าโน้ตบุ๊กเข้าระบบไม่ได้ให้ดู `ipconfig` อีกครั้ง
- ระบบตอนนี้อยู่ในโหมด dev (`AUTH_MODE: dev`) ซึ่งใครอยู่ในวง LAN เดียวกันก็เรียก API ในชื่อผู้ใช้ใดก็ได้
  ผ่าน header `X-Dev-User` ใช้วิธีนี้เฉพาะเน็ตที่บ้านหรือเครือข่ายที่ไว้ใจได้ ไม่ใช้กับ Wi-Fi สาธารณะ

#### โน้ตบุ๊กอยู่คนละที่ (เช่นที่มหาวิทยาลัย) ผ่าน Tailscale

Tailscale ต่อเครื่องของเราเข้าหากันเป็นเครือข่ายส่วนตัวที่เข้ารหัส เห็นกันเฉพาะเครื่องที่ล็อกอินบัญชีเดียวกัน
**ห้ามเปิดพอร์ตบนเราเตอร์ (port forwarding)** เพราะโหมด dev จะให้คนทั้งอินเทอร์เน็ตเข้าถึงข้อมูลนักศึกษาได้

1. ติดตั้ง Tailscale ทั้งสองเครื่อง (`winget install --id Tailscale.Tailscale --exact`) แล้วล็อกอินบัญชีเดียวกัน
2. ดู IP ของเครื่องหลักในแอป Tailscale (ขึ้นต้นด้วย `100.`) หรือรัน `tailscale ip -4` บนเครื่องหลัก
3. บนโน้ตบุ๊กใช้ IP นั้นแทน IP วง LAN: `$env:API_URL = "http://100.x.x.x:8000"; npm run dev`

เครื่องหลักต้องเปิดทิ้งไว้: ตั้ง Sleep = Never (Settings → System → Power) และเปิด
Docker Desktop → Settings → General → *Start Docker Desktop when you sign in* —
container ทุกตัวตั้ง `restart: unless-stopped` ไว้ จึงกลับมาเองเมื่อ Docker เริ่มทำงาน

---

## การทดสอบ

```bash
docker compose exec api pytest -q          # backend
npm --prefix frontend run lint             # ESLint
npx --prefix frontend tsc --noEmit -p frontend   # TypeScript
```

---

## สถานะการพัฒนา

| ส่วน | งาน | สถานะ |
| --- | --- | --- |
| 1 | ฐานข้อมูล, เข้าสู่ระบบ, RBAC, รายวิชา/กลุ่ม, นำเข้ารายชื่อ Excel | ✅ |
| 2 | แผนการสอน: อัปโหลด DOCX/PDF, สกัด JSON M-I-A-P, เวอร์ชัน | ✅ |
| 3 | ซ้อมสอนกับ AI: YouTube/ไฟล์เสียง, ถอดเสียง, LLM เทียบแผน, ไทม์ไลน์ซิงค์วิดีโอ, รองรับคลิป 30 นาทีขึ้นไป | ✅ |
| 4 | การประเมิน: Feedback รายสัปดาห์, สอบกลางภาค/ปลายภาค (คู่), กรรมการหลายคน, หน้าผลของนักศึกษา | ✅ |
| 5 | Dashboard นักศึกษา/อาจารย์, เปรียบเทียบคะแนนระหว่างกรรมการ | ✅ |
| 6 | หน้าผู้ดูแล: เกณฑ์รูบริก (รุ่นใหม่ + เปิดใช้), ตั้งค่า AI (สถานะ, โมเดล, ความยาวคลิป) | ✅ |
| 7 | KMUTNB SSO (รอสิทธิ์จากมหาวิทยาลัย) | ⬜ |
| 8 | Deploy ขึ้นเซิร์ฟเวอร์ของภาควิชา | ⬜ |
| 9 | ทดลองใช้จริง (นักศึกษา 30 คน, อาจารย์ 3 คน: ก.พ. 2570) และประเมินผล | ⬜ |

รายละเอียดแผนงาน ข้อตกลง และความเสี่ยงอยู่ใน [docs/PLAN.md](docs/PLAN.md)

---

## ข้อควรระวังเรื่องข้อมูล

- ห้าม commit ไฟล์รายชื่อนักศึกษาจริง (Excel), ไฟล์เสียง, หรือผลถอดเสียงจริงขึ้น repo นี้ (repo เป็นสาธารณะ)
- ค่าลับของเซิร์ฟเวอร์ใส่ใน `.env` (ตัวอย่างอยู่ที่ `backend/.env.example`) ห้าม commit `.env`
