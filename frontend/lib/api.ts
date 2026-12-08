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
      else if (Array.isArray(data.detail)) message = "ข้อมูลไม่ถูกต้อง: " + data.detail.map((d: { msg: string }) => d.msg).join(", ");
    } catch {}
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
