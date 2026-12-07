# ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน

ปริญญานิพนธ์ ภาควิชาคอมพิวเตอร์ศึกษา คณะครุศาสตร์อุตสาหกรรม มจพ.
ผู้จัดทำ: นายณบวร ลิ้มวัฒนะ, นางสาวจิดาภา สุขาภิรมย์ · อาจารย์ที่ปรึกษา: ดร. สมคิด แซ่หลี

แผนงานและขอบเขต: [docs/PLAN.md](docs/PLAN.md)

## โครงสร้าง

```
backend/            FastAPI + SQLAlchemy + Alembic (PostgreSQL)
frontend/           Next.js + Tailwind (หน้าจอจากต้นแบบ ยังไม่เชื่อม API)
docker-compose.yml  db (PostgreSQL) + redis + api
docs/               แผนงานและเอกสารออกแบบ
```

## รัน backend

```
docker compose up --build
docker compose exec api pytest -q
```

API docs: http://localhost:8000/docs

## สถานะ frontend

หน้าจอย้ายมาจากต้นแบบแล้ว แต่ยังอ้าง `@/lib/server/*` ของหลังบ้านปลอมเดิมที่ถูกลบ
จะเชื่อมกับ FastAPI ในรอบ 50% จึงยัง build ไม่ผ่าน
