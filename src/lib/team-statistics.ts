import type { TeamPerson } from "@/lib/team-types";

export function teamStatistics(people: readonly TeamPerson[]) {
  const active = [...new Map(people.filter((person) => person.active).map((person) => [person.id, person])).values()];
  const total = active.reduce<number | null>((sum, person) =>
    sum === null || person.applausePoints === null ? null : sum + person.applausePoints, 0);
  return { count: active.length, total, average: total === null ? null : active.length ? total / active.length : 0 };
}

export function pointsLabel(points: number | null) {
  return points === null ? "Unavailable" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(points);
}
