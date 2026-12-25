# เชื่อมต่อ KMUTNB SSO

ระบบรองรับ "เข้าสู่ระบบด้วย KMUTNB SSO" (OAuth 2.0 Authorization Code + PKCE ตาม
[เอกสาร API](https://sso.kmutnb.ac.th/site/api-document)) ใช้งานได้แล้วบนเครื่องพัฒนา (Development Mode) ขั้นตอนด้านล่างใช้เมื่อตั้งค่าเครื่องใหม่หรือเซิร์ฟเวอร์จริง
ถ้ายังไม่ใส่ค่า ปุ่ม SSO จะไม่แสดง และระบบใช้ล็อกอินด้วยรหัสผ่านตามเดิม

## 1. ลงทะเบียนแอป (เจ้าของบัญชี ICIT ทำเอง)

เข้า https://sso.kmutnb.ac.th ด้วยบัญชี ICIT → "จัดการแอป" → "เพิ่มแอปพลิเคชัน"

| ช่อง | ค่าที่ใส่ |
|---|---|
| Application Name | ระบบสนับสนุนการวัดประเมินผลรายวิชาฝึกปฏิบัติการสอน (CED) |
| หน่วยงานที่จัดการ | ภาควิชาคอมพิวเตอร์ศึกษา คณะครุศาสตร์อุตสาหกรรม |
| Homepage URL | URL ของระบบเมื่อ deploy (ต้องเป็น HTTPS) |
| Login URL | `<homepage>/api/v1/auth/sso/login` (ถ้าล็อกอินอยู่แล้วจะพาเข้าระบบเลย ถ้ายังจะส่งไป SSO) |
| Redirect URI | `http://localhost:3000/api/v1/auth/sso/callback` (ทดสอบบนเครื่อง) และ `https://<โดเมนจริง>/api/v1/auth/sso/callback` |
| Scope | `openid` `profile` `email` `student_info` (ไม่ขอ `pid`) |
| Allowed Account Types | นักศึกษา, บุคลากร (และอาจารย์พิเศษ ถ้ามีกรรมการภายนอก) |
| Specific Username | username ของคนที่จะทดสอบระหว่าง Development Mode เช่น `s68xxxxxxxxxx` และ username อาจารย์ |

เหตุผลของแต่ละ scope (ใช้ตอบตอนขอ Approved Mode):
- `profile` / `openid`: รู้ว่าใครเข้าสู่ระบบ และเป็นนักศึกษาหรือบุคลากร
- `student_info`: ใช้รหัสนักศึกษา 13 หลักผูกกับบัญชีที่สร้างจากรายชื่อรายวิชา
- `email`: ผูกบัญชีอาจารย์ที่ผู้ดูแลสร้างไว้

## 2. ใส่ค่าใน `backend/.env` (ไฟล์นี้ไม่ถูก commit)

```
SSO_CLIENT_ID=<Client ID>
SSO_CLIENT_SECRET=<Client Secret>
SSO_REDIRECT_URI=http://localhost:3000/api/v1/auth/sso/callback
```

จากนั้น `docker compose restart api` หน้า login จะแสดงปุ่ม "เข้าสู่ระบบด้วย KMUTNB SSO"
ถ้า SSO ตอบ `invalid_request` ตอนแลก token เพราะไม่รับ PKCE ให้ใส่ `SSO_PKCE=false`
บนเซิร์ฟเวอร์จริงให้ตั้ง `COOKIE_SECURE=true` และ `AUTH_MODE=local`

## 3. ระบบผูกบัญชีอย่างไร

- นักศึกษา: เข้าได้เฉพาะคนที่อยู่ในรายชื่อที่นำเข้า ถ้าไม่มีจะเห็น "ยังไม่มีบัญชีของท่านในระบบ"
- บุคลากร (`personnel`, `templecturer`) ที่ยังไม่มีบัญชี: ระบบสร้างบัญชีอาจารย์ที่ยังใช้ไม่ได้ แล้วพาไปหน้า `/login/request-access` ให้กด "ส่งคำขอสิทธิ์อาจารย์"
  admin อนุมัติหรือปฏิเสธที่เมนู "บัญชีอาจารย์" (ส่วน "คำขอสิทธิ์อาจารย์") อนุมัติแล้วกด SSO อีกครั้งก็เข้าได้ ถูกปฏิเสธแล้วส่งใหม่ได้
  ที่ไม่ให้สิทธิ์อัตโนมัติ เพราะบุคลากรทุกคนในมหาวิทยาลัยเป็น `personnel` เหมือนกัน
- บุคลากรที่ admin สร้างบัญชีไว้ก่อนแล้ว (อีเมลตรงกับ SSO) เข้าได้ทันที ไม่ต้องขอสิทธิ์
- ครั้งแรก: นักศึกษาผูกด้วยรหัส 13 หลัก (จาก `student_info.stu_code` หรือ username `s` + 13 หลัก) ส่วนบุคลากรผูกด้วยอีเมลที่ตรงกับบัญชีในระบบ
- ครั้งต่อไป: ใช้ username ของ SSO ที่บันทึกไว้ (`users.sso_subject`)
- นักศึกษาที่ยังไม่เคยเปลี่ยนรหัสผ่านแรก (= รหัส 13 หลัก) จะถูกลบรหัสผ่านนั้นทิ้งเมื่อเข้าด้วย SSO ครั้งแรก เพราะเป็นรหัสที่คนอื่นเดาได้ จากนั้นเข้าได้ทาง SSO เท่านั้น
- อีเมลที่ SSO ส่งมาปกติคือ `<username>@kmutnb.ac.th` ถ้าใครเข้าไม่ได้ ดู `docker compose logs api` จะมีบรรทัด `KMUTNB SSO:` บอก username ประเภทบัญชี และอีเมล

## 4. ก่อนขอ Approved Mode (สำนักคอมพิวเตอร์ฯ ตรวจ 3-5 วันทำการ)

- deploy บน HTTPS แล้ว และ Redirect URI ของโดเมนจริงลงทะเบียนไว้
- มีหน้านโยบายความเป็นส่วนตัว คู่มือการใช้งาน และช่องทางติดต่อผู้ดูแล
- ทดสอบใน Development Mode ครบ: เข้าได้ทั้งนักศึกษาและอาจารย์ กดไม่อนุญาต และคนที่ไม่มีบัญชี

## ไฟล์ที่เกี่ยวข้อง

- `backend/app/services/sso.py`: เรียก `/auth/authorize`, `/auth/token`, `/resources/userinfo`
- `backend/app/routers/sso.py`: `GET /api/v1/auth/sso/status | login | callback`
- `backend/tests/test_sso.py`: ทดสอบโดยจำลองเซิร์ฟเวอร์ SSO
- `frontend/app/login/page.tsx`: ปุ่ม SSO และข้อความ error (`/login?sso_error=...`)
- `frontend/app/login/request-access/page.tsx`: หน้าขอสิทธิ์อาจารย์ · `frontend/app/admin/instructors/page.tsx`: อนุมัติคำขอ
