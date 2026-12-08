// TEMPORARY mock data.
export type MidtermCommitteeRecord = { id: string; courseId: string; cohort: string; groupNumber: number; slot: number; instructorId: string; updatedAt: number };

export async function listMidtermCommittees(_courseId: string, _cohort: string): Promise<MidtermCommitteeRecord[]> {
  return [];
}
