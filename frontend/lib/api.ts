export type Role = "student" | "instructor" | "admin";

export type User = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  student_number: string | null;
  must_change_password: boolean;
  is_active: boolean;
};

export type CourseSummary = {
  id: string;
  code: string;
  name: string;
  academic_year: number;
  semester: number;
  student_count: number;
};

export type Group = { id: string; number: number; room: string | null; schedule: string | null; instructor: User | null; student_count: number };
export type Cohort = {
  id: string;
  name: string;
  groups: Group[];
  students: { seq: number; group_number: number | null; student: User }[];
};
export type CourseDetail = CourseSummary & { cohorts: Cohort[] };

export type ImportReport = {
  dry_run: boolean;
  cohorts: { name: string; students: number; groups: number; ungrouped: number }[];
  new_accounts: number;
  existing_accounts: number;
  warnings: string[];
};

export type StageCode = "M" | "I" | "A" | "P";
export type MiapStage = { code: StageCode; name: string; content: string; minutes: number | null };
export type StructuredPlan = {
  title: string;
  course: string | null;
  learner_level: string | null;
  duration_minutes: number;
  objectives: string;
  stages: MiapStage[];
  assessment: string;
  time_source: "stage-table" | "total-only" | "default";
  mapping_confidence: "low" | "medium" | "high";
  warnings: string[];
  edited_by_owner: boolean;
};
export type PlanOwner = { id: string; full_name: string; student_number: string | null };
export type LessonPlanVersion = {
  id: string;
  version_no: number;
  original_filename: string;
  file_format: string;
  file_size: number;
  extraction_meta: { page_count: number | null; confidence: string; warnings: string[] };
  structured: StructuredPlan;
  created_at: string;
};
export type LessonPlan = { id: string; owner: PlanOwner; title: string; created_at: string; updated_at: string; versions: LessonPlanVersion[] };
export type LessonPlanSummary = {
  id: string;
  title: string;
  latest_version: number;
  owner: PlanOwner;
  stage_count: number;
  duration_minutes: number;
  edited_by_owner: boolean;
  created_at: string;
  updated_at: string;
};

export const STAGE_INFO: Record<StageCode, string> = {
  M: "ขั้นนำ / สร้างแรงจูงใจ",
  I: "ขั้นให้เนื้อหา",
  A: "ขั้นฝึกปฏิบัติ / ประยุกต์",
  P: "ขั้นสรุป / ตรวจสอบความก้าวหน้า",
};

export function thaiDate(iso: string) {
  return new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

export const roleLabel: Record<Role, string> = {
  student: "นักศึกษา",
  instructor: "อาจารย์",
  admin: "ผู้ดูแลระบบ",
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const response = await fetch(`/api/v1${path}`, {
    credentials: "same-origin",
    ...rest,
    headers: json === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (!response.ok) {
    let message = `เกิดข้อผิดพลาด (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (typeof data.detail?.message === "string") message = data.detail.message;
      else if (Array.isArray(data.detail)) message = "ข้อมูลไม่ถูกต้อง: " + data.detail.map((d: { msg: string }) => d.msg).join(", ");
    } catch {}
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
