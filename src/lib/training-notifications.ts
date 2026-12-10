export type TrainingNoticeAssignment = {
  id: number; userId: number; trainerId: number; parentId: number | null;
  status: string; deadlineAt: string | null;
};

export function crewTrainingStatus(assignments: readonly TrainingNoticeAssignment[], now: number) {
  const actionable = assignments.filter((item) => item.status === "available" || item.status === "disputed");
  if (actionable.length) return {
    kind: "action" as const, count: actionable.length,
    overdue: actionable.some((item) => item.deadlineAt !== null && Date.parse(item.deadlineAt) < now),
  };
  if (assignments.some((item) => item.status === "awaiting_confirmation")) return { kind: "awaiting" as const };
  if (assignments.some((item) => item.status === "locked")) return { kind: "locked" as const };
  return { kind: "complete" as const };
}

export function trainingNotifications(assignments: readonly TrainingNoticeAssignment[], actorId: number, now: number) {
  const learning = assignments.filter((item) => item.userId === actorId &&
    (item.status === "awaiting_confirmation" || (item.parentId === null && item.status === "available")));
  const crew = assignments.filter((item) => item.trainerId === actorId && item.userId !== actorId &&
    (item.status === "available" || item.status === "disputed"));
  const all = [...new Map([...learning, ...crew].map((item) => [item.id, item])).values()];
  const overdue = (items: readonly TrainingNoticeAssignment[]) => items.some((item) =>
    item.deadlineAt !== null && Date.parse(item.deadlineAt) < now);
  return { learning: learning.length, crew: crew.length, total: all.length,
    learningOverdue: overdue(learning), crewOverdue: overdue(crew), overdue: overdue(all) };
}
