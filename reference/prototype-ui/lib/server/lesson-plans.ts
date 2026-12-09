// TEMPORARY mock data until the pages call FastAPI /api/v1/lesson-plans.
export type LessonPlanSummary = {
  id: string; title: string; course: string; learnerLevel: string; durationMinutes: number;
  status: string; currentVersion: number; structureScore: number; alignmentScore: number; updatedAt: number;
};

const now = Date.now();
const DAY = 86_400_000;

const PLANS: LessonPlanSummary[] = [
  { id: "plan-1", title: "การเขียนโปรแกรมเบื้องต้นด้วย Python", course: "วิทยาการคำนวณ", learnerLevel: "ม.4", durationMinutes: 50, status: "reviewed", currentVersion: 2, structureScore: 86, alignmentScore: 78, updatedAt: now - 2 * DAY },
  { id: "plan-2", title: "ตัวแปรและชนิดข้อมูล", course: "วิทยาการคำนวณ", learnerLevel: "ม.4", durationMinutes: 50, status: "submitted", currentVersion: 1, structureScore: 72, alignmentScore: 0, updatedAt: now - 6 * DAY },
];

export async function listLessonPlans(_userId: string): Promise<LessonPlanSummary[]> {
  return PLANS;
}
