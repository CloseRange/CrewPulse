import { isInspectionIssue } from "@/lib/checklist-inspection";
import { taskActionable } from "@/lib/assigned-task-notifications";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";

type Task = AssignedTaskWorkspace["assignments"][number];

export function dashboardBusinessDate(now: number, timezone: string, start: string | null): string | null {
  if (!start) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  const date = new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`);
  if (`${part("hour")}:${part("minute")}:${part("second")}` < start.slice(0, 8)) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function dashboardSharedOperations(tasks: readonly Task[], businessDate: string, now: number) {
  const rows = [...new Map(tasks.filter((task) => task.isSharedStore && !task.isOptional &&
    task.businessDate === businessDate && ![0, 6, 8].includes(task.status)).map((task) => [task.id, task])).values()];
  const completed = rows.filter((task) => task.status === 5).length;
  const missed = rows.filter((task) => task.status === 7).length;
  const upcoming = rows.filter((task) => [1, 2, 4].includes(task.status) && Date.parse(task.availableAt) > now).length;
  const actionable = rows.filter((task) => taskActionable(task, now)).length;
  const awaiting = rows.filter((task) => task.status === 3).length;
  return { total: rows.length, completed, missed, upcoming, actionable, awaiting };
}

export function dashboardHasInspectionIssue(task: Task) {
  const issue = (id: number, value: boolean | string | null) => {
    const requirement = task.checklist.find((item) => item.id === id);
    return requirement?.responseType === "yes_no" && isInspectionIssue({
      answer: typeof value === "boolean" ? value : null, expectedAnswer: requirement.expectedAnswer,
    });
  };
  return task.checklist.some((item) => issue(item.id, item.response)) ||
    task.history.some((entry) => entry.checklist.some((item) => issue(item.requirementId, item.response)));
}
