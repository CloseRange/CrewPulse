export type TaskNoticeAssignment = {
  id: number;
  userId: number | null;
  teamId: number | null;
  isSharedStore: boolean;
  status: number;
  availableAt: string;
  dueAt: string | null;
  isRecurring: boolean;
  isOptional: boolean;
};

export function taskActionable(task: TaskNoticeAssignment, now = Date.now()) {
  return [1, 2, 4].includes(task.status) && new Date(task.availableAt).getTime() <= now &&
    !(task.dueAt && new Date(task.dueAt).getTime() <= now);
}

export function taskOverdue(task: TaskNoticeAssignment, now = Date.now()) {
  return [1, 2, 4].includes(task.status) && task.dueAt !== null && new Date(task.dueAt).getTime() <= now;
}

export function crewTaskStatistics(
  assignments: readonly TaskNoticeAssignment[], directReportIds: readonly number[], now: number,
) {
  const reports = new Set(directReportIds);
  const seen = new Set<number>();
  const byEmployee = new Map<number, { outstanding: number; overdue: number }>();
  let outstanding = 0;
  let overdue = 0;
  for (const task of assignments) {
    if (task.isOptional || task.userId === null || !reports.has(task.userId) || task.teamId !== null || task.isSharedStore ||
      seen.has(task.id) || !taskActionable(task, now)) continue;
    seen.add(task.id);
    const employee = byEmployee.get(task.userId) ?? { outstanding: 0, overdue: 0 };
    employee.outstanding++;
    outstanding++;
    if (taskOverdue(task, now)) {
      employee.overdue++;
      overdue++;
    }
    byEmployee.set(task.userId, employee);
  }
  return { outstanding, overdue, byEmployee };
}
