// TEMPORARY mock data.
export type WeeklyFeedbackRecord = { id: string; courseId: string; studentId: string; instructorId: string; week: number; comment: string; updatedAt: number };

export async function listWeeklyFeedback(_courseId: string, _instructorId: string): Promise<WeeklyFeedbackRecord[]> {
  return [];
}
