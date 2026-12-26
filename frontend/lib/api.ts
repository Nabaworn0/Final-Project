export type Role = "student" | "instructor" | "admin";

export type User = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  student_number: string | null;
  must_change_password: boolean;
  sso?: boolean; // signed in through KMUTNB SSO
  is_active: boolean;
  access_request?: "new" | "pending" | "rejected" | null; // staff asking for instructor access through SSO
};

export type CourseSummary = {
  id: string;
  code: string;
  name: string;
  academic_year: number;
  semester: number;
  student_count: number;
  cohort_count: number;
};

export type Group = { id: string; number: number; room: string | null; schedule: string | null; instructor: User | null; student_count: number };
export type Cohort = {
  id: string;
  name: string;
  groups: Group[];
  students: { seq: number; group_number: number | null; student: User }[];
};
export type CourseDetail = CourseSummary & { cohorts: Cohort[] };

export type AttendanceStatus = "present" | "late" | "absent" | "leave";
export type AttendanceSheet = {
  cohort_id: string;
  week: number;
  rows: {
    seq: number;
    group_number: number | null;
    student: User;
    status: AttendanceStatus | null;
    marked_at: string | null;
    totals: Partial<Record<AttendanceStatus, number>>;
  }[];
};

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

export type ClipSource = "youtube" | "audio";
export type JobStatus = "queued" | "downloading" | "transcribing" | "analyzing" | "done" | "failed";
export type Job = {
  id: string; status: JobStatus; progress: number; engine: string; error: string | null;
  created_at: string; started_at: string | null; finished_at: string | null;
};
export type TeachingSession = {
  id: string; title: string; source: ClipSource;
  youtube_url: string | null; youtube_id: string | null; audio_filename: string | null; audio_size: number | null;
  lesson_plan_id: string | null; lesson_plan_title: string | null; created_at: string; latest_job: Job | null;
};
export type Segment = { start: number; end: number; text: string };
export type Transcript = { job_id: string; engine: string; duration_s: number; processing_s: number; segments: Segment[] };
export type Alignment = "high" | "medium" | "low" | "none";
export type StageResult = {
  code: StageCode; planned_min: number | null; actual_min: number; start_s: number | null; end_s: number | null;
  segment_count: number; alignment: Alignment; taught: string[]; missing: string[]; comment: string;
};
export type TimingStatus = "on_time" | "over" | "under" | "missing" | "no_plan";
export type StageTiming = {
  code: StageCode; planned_min: number | null; actual_min: number; diff_min: number | null;
  status: TimingStatus; start_s: number | null;
};
export type Analysis = {
  job_id: string; plan_version_id: string | null; plan_version_no: number | null; analyzed_at: string | null;
  model: string; processing_s: number;
  segment_stages: (StageCode | "O")[]; stages: StageResult[]; timing: StageTiming[]; created_at: string;
};

export const SOURCE_LABEL: Record<ClipSource, string> = { youtube: "คลิป YouTube", audio: "ไฟล์เสียง" };
export const JOB_LABEL: Record<JobStatus, string> = {
  queued: "รอคิว", downloading: "กำลังดาวน์โหลดเสียง", transcribing: "กำลังถอดเสียง",
  analyzing: "กำลังเทียบกับแผน", done: "เสร็จแล้ว", failed: "ไม่สำเร็จ",
};
export const ALIGNMENT_LABEL: Record<Alignment, string> = { high: "ตรงตามแผน", medium: "ตรงบางส่วน", low: "ตรงน้อย", none: "ไม่พบ" };
export const isActive = (job: Job | null) => !!job && !["done", "failed"].includes(job.status);

export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : String(m)) + ":" + String(r).padStart(2, "0");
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
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login") && !path.startsWith("/auth/dev-handoff")) {
      window.location.href = "/login";
    }
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

// --- Part 4: evaluation ---------------------------------------------------------------------

export type ExamKind = "midterm" | "final";
export const EXAM_LABEL: Record<ExamKind, string> = { midterm: "สอบกลางภาค", final: "สอบปลายภาค" };
export type Person = { id: string; full_name: string };
export type RubricItem = { id: string; code: string; title: string; max_score: number };
export type RubricCriterion = { number: number; section: string; form: string; title: string; max_score: number; items: RubricItem[]; phrases: Phrases };
export type Tone = "good" | "fair" | "improve";
export const TONES: { tone: Tone; label: string }[] = [
  { tone: "good", label: "ทำได้ดี" }, { tone: "fair", label: "พอใช้" }, { tone: "improve", label: "ควรปรับปรุง" },
];
/** Comments to press for a point of the form. */
export type Phrases = Record<Tone, string[]>;
/** An instructor's own phrase; criterion is the title of the point. */
export type CommentPhrase = { id: string; criterion: string; tone: Tone; text: string };
/** What the instructor has typed about a point for two students or more. */
export type FrequentPhrases = { criterion: string; texts: string[] };
export type Rubric = { id: string; name: string; version: number; criteria: RubricCriterion[] };
export type EvaluationStatus = "draft" | "submitted";
export const EVAL_STATUS_LABEL: Record<EvaluationStatus, string> = { draft: "ร่าง", submitted: "ส่งผลแล้ว" };
export type ExamStudent = {
  enrollment_id: string; seq: number; student_id: string; student_number: string | null; full_name: string;
  group_number: number | null; final_team: number | null;
  my_evaluation_id: string | null; my_status: EvaluationStatus | null; my_total: number | null;
  submitted_count: number;
  former_count: number; // of those, by someone not on the student's committee now
  committee_count: number; // the room's committee without the student's own practice instructor
  can_evaluate: boolean;
  order: number | null; // when they teach in their exam group; a pair shares one
  advisor: Person | null; // the instructor of their practice group
  subject: string | null; topic: string | null; // filled in by the student
};
export type PairMode = "instructor" | "student" | "score";
export type ScoredPerson = { enrollment_id: string; full_name: string; student_number: string | null; score: number | null };
/** Pairs suggested by the midterm scores, the stronger student first; waiting: nobody to pair with, or no score yet. */
export type ScorePairs = { pairs: ScoredPerson[][]; waiting: ScoredPerson[] };
export type ExamRoomStatus = "waiting" | "running" | "ended";
export const ROOM_STATUS_LABEL: Record<ExamRoomStatus, string> = {
  waiting: "ยังไม่เริ่มสอบ", running: "กำลังสอบ", ended: "จบการสอบแล้ว",
};
export type ExamRoom = {
  id: string; number: number; place: string | null; status: ExamRoomStatus;
  started_at: string | null; started_by: Person | null; ended_at: string | null;
  now_order: number | null; // the place in the order that is teaching now
  committee: Person[]; i_am_committee: boolean; students: ExamStudent[];
};
/** One class in one exam: its exam groups (two to begin with), each with a room, started and ended on its own. starts_at is the planned time. */
export type ExamClass = { cohort_id: string; cohort: string; starts_at: string | null; entries_open_at: string | null; rooms: ExamRoom[]; unseated: ExamStudent[] };
export type ExamBoard = { course_id: string; kind: ExamKind; pair_mode: PairMode; classes: ExamClass[]; instructors: Person[] };
export type PairPerson = { enrollment_id: string; full_name: string; student_number: string | null };
export type MyExamEntry = { kind: ExamKind; subject: string | null; topic: string | null; open: boolean; can_edit: boolean };
export type MyExam = {
  entries: MyExamEntry[];
  enrollment_id: string; course: string; term: string; cohort: string; pair_mode: PairMode; team: number | null;
  partners: PairPerson[]; asked: PairPerson | null; incoming: PairPerson[]; candidates: PairPerson[];
  rooms: MyExamRoom[];
};
export type MyExamRoom = {
  kind: ExamKind; number: number; place: string | null; starts_at: string | null; ended_at: string | null; status: ExamRoomStatus;
  order: number | null; now_order: number | null; queue: { order: number; names: string[] }[];
};
export type CriterionTotal = { number: number; score: number | null; max_score: number };
export type Evaluation = {
  id: string | null; rubric_id: string; kind: ExamKind; enrollment_id: string; student: Person; student_number: string | null;
  group_number: number | null; cohort: string; final_team: number | null; teammates: Person[]; evaluator: Person;
  status: EvaluationStatus | null; subject: string | null; topic: string | null; taught_on: string | null; scores: Record<string, number>;
  criterion_comments: Record<string, string>; comment: string | null; total: number | null; criteria: CriterionTotal[];
  scored_items: number; item_count: number; updated_at: string | null; submitted_at: string | null;
};
export type ExamResult = {
  kind: ExamKind; enrollment_id: string; course_id: string; course: string; term: string; cohort: string; evaluations: Evaluation[];
  average_total: number | null; average_criteria: CriterionTotal[];
};
export type WeeklyFeedback = { id: string; week: number; comment: string; instructor: Person; updated_at: string };
export type WeeklyStudent = {
  enrollment_id: string; course_id: string; course: string; term: string; cohort: string; group_id: string | null; group_number: number | null; seq: number;
  student_number: string | null; full_name: string; feedback: WeeklyFeedback[];
};
export type MyWeeklyFeedback = {
  enrollment_id: string; course_id: string; course: string; term: string; cohort: string; feedback: WeeklyFeedback[];
};
/** "ฝึกปฏิบัติการสอน · 1/2569 · CED-2DERA": course names repeat across terms, so the term is always shown. */
export const courseLabel = (c: { course: string; term: string; cohort: string }) => `${c.course} · ${c.term} · ${c.cohort}`;
export const score = (n: number | null | undefined) => (n === null || n === undefined ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(n * 10 % 1 === 0 ? 1 : 2));

// --- dashboards (Part 5) ---
export type ExamSummary = { submitted: number; former: number; committee: number; average_total: number | null; criteria: CriterionTotal[] };
export type ProgressStudent = {
  enrollment_id: string; cohort: string; group_number: number | null; group_instructor: string | null; seq: number;
  student_number: string | null; full_name: string; final_team: number | null; feedback_weeks: number[];
  latest_feedback: WeeklyFeedback | null; midterm: ExamSummary; final: ExamSummary;
};
/** How one practice went, levels only: the clip and the words in it stay the student's own. */
export type PracticeResult = { practised_at: string; stages: { code: StageCode; alignment: Alignment; timing: TimingStatus }[] };
export type PracticeStudent = {
  enrollment_id: string; cohort: string; group_number: number | null; seq: number; student_number: string | null; full_name: string;
  plans: { id: string; title: string; latest_version: number; updated_at: string }[];
  sessions: number; analyzed: number; last_practice_at: string | null;
  results: PracticeResult[]; // oldest first; only for the instructor of their practice group
};
export type CourseProgress = { course_id: string; rubric_id: string; students: ProgressStudent[] };
export type EvaluatorScore = { evaluator: Person; total: number; criteria: CriterionTotal[] };
export type ComparedStudent = {
  enrollment_id: string; cohort: string; group_number: number | null; student_number: string | null; full_name: string;
  scores: EvaluatorScore[]; average: number | null; spread: number | null; flagged: boolean;
};
export type EvaluatorTendency = { evaluator: Person; evaluated: number; mean_total: number; mean_difference: number | null; compared: number };
export type EvaluatorComparison = {
  course_id: string; rubric_id: string; kind: ExamKind; threshold: number; students: ComparedStudent[]; evaluators: EvaluatorTendency[];
};
/** Chart colours (validated for colour-blind separation): midterm blue, final orange. */
export const EXAM_COLOR: Record<ExamKind, string> = { midterm: "#257de0", final: "#d4890a" };

/** Rubrics by id (an evaluation is read against the version it was scored on). */
export async function loadRubrics(ids: string[]): Promise<Record<string, Rubric>> {
  const unique = [...new Set(ids)];
  const list = await Promise.all(unique.map((id) => api<Rubric>(`/rubrics/${id}`)));
  return Object.fromEntries(list.map((r) => [r.id, r]));
}

// --- admin (Part 6) ---
export type RubricSummary = {
  id: string; name: string; version: number; is_active: boolean; created_at: string;
  criteria_count: number; item_count: number; total: number; evaluation_count: number;
};
export type RubricDraft = {
  name: string;
  criteria: { section: string; form: string; title: string; items: { title: string; max_score: number }[]; phrases: Phrases }[];
};
export type AiSettings = { llm_model: string; max_video_minutes: number };
export type AiStatus = {
  ollama_ok: boolean; ollama_error: string | null; models: { name: string; size_gb: number }[]; worker_ok: boolean;
  jobs: Record<string, number>; recent_failures: { finished_at: string | null; error: string | null }[];
  settings: AiSettings; defaults: AiSettings; asr_engine: string;
};
