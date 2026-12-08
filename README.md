# ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน

ปริญญานิพนธ์ ภาควิชาคอมพิวเตอร์ศึกษา คณะครุศาสตร์อุตสาหกรรม มจพ.
ผู้จัดทำ: นายณบวร ลิ้มวัฒนะ, นางสาวจิดาภา สุขาภิรมย์ · อาจารย์ที่ปรึกษา: ดร. สมคิด แซ่หลี

**แผนงาน ขอบเขต สถาปัตยกรรม และสถานะ:** [docs/PLAN.md](docs/PLAN.md)

## โครงสร้าง

```
backend/                FastAPI + SQLAlchemy + Alembic (PostgreSQL)
frontend/               Next.js + Tailwind + shadcn/ui (กำลังเขียนใหม่ รอบ 50%)
docker-compose.yml      db (PostgreSQL) + redis + api
docs/                   แผนงาน และผลการทดลอง (docs/results/)
experiments/whisperx/   ชุดทดลองถอดเสียงภาษาไทย
reference/prototype-ui/ หน้าจอต้นแบบเดิม (อ้างอิงหน้าตาเท่านั้น ไม่ได้ build)
```

## รันเว็บ (frontend)

ที่โฟลเดอร์โปรเจกต์:

```
npm install      # ครั้งแรก
npm run dev      # http://localhost:3000
```

## รัน backend

ต้องมี Docker Desktop

```
docker compose up -d --build
docker compose exec api pytest -q
```

- API docs (Swagger): http://localhost:8000/docs
- ตรวจสถานะ: http://localhost:8000/api/v1/health
- `worker` (Celery) ทำงานเบื้องหลัง: ดาวน์โหลดเสียงจาก YouTube แล้วถอดเสียงด้วย OpenThai2.1 ASR Edge (CPU, < 1 GB RAM) ครั้งแรกจะดาวน์โหลดโมเดล ~260 MB เก็บใน volume `models`
- ดู log ของ worker: `docker compose logs -f worker`
