# ER Diagram — ฐานข้อมูลระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน

สถานะ ณ 2026-12-08 (Alembic migration 0001–0007) · PostgreSQL 17
ตารางการประเมินด้วยรูบริก (รายสัปดาห์ / กลางภาค / ปลายภาคแบบคู่) จะเพิ่มใน Part 4

รูปสำหรับใส่เล่ม (ยังเป็นรุ่น 0005 ยังไม่มีคอลัมน์ไฟล์เสียง จะสร้างใหม่พร้อม Part 4): [er-diagram.png](er-diagram.png) (4880×4579) · [er-diagram.svg](er-diagram.svg) (ขยายได้ไม่แตก)

```mermaid
erDiagram
    users {
        uuid id PK
        varchar email UK
        varchar full_name
        enum role "student | instructor | admin"
        varchar student_number UK "13 หลัก (นักศึกษา)"
        varchar password_hash "PBKDF2"
        varchar sso_subject UK "KMUTNB SSO (ภายหลัง)"
        boolean is_active
        boolean must_change_password
        timestamptz created_at
    }
    auth_sessions {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK "SHA-256"
        timestamptz expires_at
        timestamptz created_at
    }
    courses {
        uuid id PK
        varchar code
        varchar name
        int academic_year
        int semester
        uuid created_by FK
        timestamptz created_at
    }
    cohorts {
        uuid id PK
        uuid course_id FK
        varchar name "เช่น CED, TCT"
    }
    student_groups {
        uuid id PK
        uuid cohort_id FK
        int number
        varchar room
        varchar schedule "วันและเวลาซ้อมสอน"
        uuid instructor_id FK "อาจารย์ผู้รับผิดชอบ"
    }
    enrollments {
        uuid id PK
        uuid cohort_id FK
        uuid student_id FK
        uuid group_id FK
        int seq "ลำดับในรายชื่อ"
    }
    lesson_plans {
        uuid id PK
        uuid owner_id FK
        varchar title
        timestamptz created_at
        timestamptz updated_at
    }
    lesson_plan_versions {
        uuid id PK
        uuid plan_id FK
        int version_no
        varchar original_filename
        varchar file_format "pdf | docx"
        varchar file_path
        int file_size
        varchar sha256
        text extracted_text
        jsonb extraction_meta
        jsonb structured "ขั้น M-I-A-P และนาที"
        timestamptz created_at
    }
    teaching_sessions {
        uuid id PK
        uuid student_id FK
        uuid lesson_plan_id FK
        varchar title
        enum source "youtube | audio"
        varchar youtube_url "null ถ้าเป็นไฟล์เสียง"
        varchar youtube_id
        varchar audio_path "ไฟล์เสียงที่เก็บไว้"
        varchar audio_filename
        int audio_size "ไบต์"
        timestamptz created_at
    }
    analysis_jobs {
        uuid id PK
        uuid session_id FK
        enum status "queued | downloading | transcribing | analyzing | done | failed"
        int progress "0-100"
        varchar engine
        text error
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
    }
    transcripts {
        uuid id PK
        uuid job_id FK,UK
        varchar engine "OpenThai2.1 ASR Edge"
        float duration_s
        float processing_s
        jsonb segments "start, end, text"
        timestamptz created_at
    }
    alignment_results {
        uuid id PK
        uuid job_id FK,UK
        uuid plan_version_id FK
        varchar model "Typhoon2.5-Qwen3-4B"
        float processing_s
        jsonb segment_stages "M/I/A/P/O ต่อช่วง"
        jsonb stages "ผลเทียบแผนรายขั้น"
        timestamptz created_at
    }

    users ||--o{ auth_sessions : "เข้าสู่ระบบ"
    users |o--o{ courses : "สร้าง"
    courses ||--o{ cohorts : "มีชั้นเรียน"
    cohorts ||--o{ student_groups : "แบ่งกลุ่ม"
    users |o--o{ student_groups : "รับผิดชอบกลุ่ม"
    cohorts ||--o{ enrollments : "มีนักศึกษา"
    users ||--o{ enrollments : "ลงทะเบียน"
    student_groups |o--o{ enrollments : "อยู่กลุ่ม"
    users ||--o{ lesson_plans : "เป็นเจ้าของ"
    lesson_plans ||--|{ lesson_plan_versions : "มีเวอร์ชัน"
    users ||--o{ teaching_sessions : "ซ้อมสอน"
    lesson_plans |o--o{ teaching_sessions : "ใช้อ้างอิง"
    teaching_sessions ||--o{ analysis_jobs : "วิเคราะห์ (ลองใหม่ได้)"
    analysis_jobs ||--o| transcripts : "ผลถอดเสียง"
    analysis_jobs ||--o| alignment_results : "ผลเทียบแผน"
    lesson_plan_versions |o--o{ alignment_results : "เทียบกับเวอร์ชัน"
```

## คำอธิบายตาราง

| ตาราง | เก็บอะไร | ความสัมพันธ์ที่สำคัญ |
|---|---|---|
| `users` | บัญชีทุกบทบาท (นักศึกษา อาจารย์ ผู้ดูแลระบบ) | บทบาทแยกด้วย `role` (RBAC) |
| `auth_sessions` | การเข้าสู่ระบบ เก็บเฉพาะ hash ของ token | ผู้ใช้ 1 คน มีได้หลาย session |
| `courses` | รายวิชาฝึกปฏิบัติการสอนในแต่ละภาคเรียน | ไม่ซ้ำกันที่ (code, academic_year, semester) |
| `cohorts` | ชั้นเรียนในรายวิชา เช่น CED, TCT (1 ชีตในไฟล์รายชื่อ) | รายวิชา 1 วิชา มีหลายชั้น |
| `student_groups` | กลุ่ม/ห้องซ้อมสอน วันเวลา และอาจารย์ผู้รับผิดชอบ | ชั้นละ 4 กลุ่ม |
| `enrollments` | นักศึกษาในชั้นเรียน และกลุ่มที่สังกัด | ตารางเชื่อม users กับ cohorts (กลุ่มว่างได้) |
| `lesson_plans` | แผนการสอนของนักศึกษา | นักศึกษา 1 คน มีหลายแผน |
| `lesson_plan_versions` | ไฟล์แต่ละเวอร์ชัน ข้อความที่อ่านได้ และขั้น M-I-A-P (JSONB) | แผน 1 แผน มีอย่างน้อย 1 เวอร์ชัน |
| `teaching_sessions` | การซ้อมสอนให้ AI ช่วยดู (ลิงก์ YouTube หรือไฟล์เสียง) และแผนที่ใช้อ้างอิง | เจ้าของเห็นคนเดียว · ไม่เก็บวิดีโอ แต่เก็บไฟล์เสียงที่อัปโหลดไว้เปิดฟัง |
| `analysis_jobs` | งานวิเคราะห์แต่ละรอบ สถานะและความคืบหน้า | สั่งวิเคราะห์ซ้ำได้ จึงเป็น 1 ต่อหลาย |
| `transcripts` | ข้อความถอดเสียงพร้อมเวลาแต่ละช่วง | งาน 1 งาน มีผลถอดเสียงได้ 1 ชุด |
| `alignment_results` | ผล LLM เทียบคลิปกับแผน (เป็นข้อเสนอแนะ ผู้ประเมินตัดสิน) | ผูกกับเวอร์ชันแผนที่ใช้เทียบ |

## หมายเหตุการลบข้อมูล
- ลบผู้ใช้ → ลบ session แผนการสอน การลงทะเบียน และคลิปของผู้นั้นด้วย (CASCADE)
- ลบอาจารย์ → กลุ่มที่รับผิดชอบยังอยู่ แต่ไม่มีผู้รับผิดชอบ (SET NULL)
- ลบแผนการสอน → คลิปที่อ้างอิงยังอยู่ แต่ไม่ผูกแผน และผลวิเคราะห์เดิมยังเก็บไว้ (SET NULL)
- ไฟล์แผนการสอนเก็บในโฟลเดอร์ `uploads` ฐานข้อมูลเก็บแค่ที่อยู่ไฟล์ (`file_path`) และ `sha256`
