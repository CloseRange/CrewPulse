"use client";

import { createElement, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { RoleBadge } from "@/components/role-badge";
import { TeamDialog } from "@/components/team-dialog";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import { formatTaskCountdown } from "@/lib/task-countdown";
import type { TrainingWorkspace } from "@/lib/training";

type Assignment = TrainingWorkspace["assignments"][number];
type Group = TrainingWorkspace["assignedGroups"][number];
type Filter = "outstanding" | "upcoming" | "completed";

const statusLabels: Record<Assignment["status"], string> = {
  locked: "Locked", available: "Available", awaiting_confirmation: "Ready to confirm",
  completed: "Completed", disputed: "Waiting for trainer", exempt: "Exempt", cancelled: "Cancelled",
};

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function priority(item: Assignment) {
  return item.status === "awaiting_confirmation" ? 0
    : item.status === "available" && item.parentId === null ? 1
    : item.status === "available" ? 2 : 3;
}

function shortName(name: string, group: string) {
  if (!name.toLowerCase().startsWith(group.toLowerCase())) return name;
  const suffix = name.slice(group.length);
  const match = suffix.match(/^\s*[:–—-]\s*(.+)$/);
  return match?.[1] ?? name;
}

export function groupTrainingAssignments(items: Assignment[], groups: Group[], userId: number) {
  const byId = new Map(items.filter((item) => item.userId === userId).map((item) => [item.id, item]));
  const seen = new Set<number>();
  const grouped = groups.filter((group) => group.userId === userId).map((group) => {
    const assignments = group.assignmentIds.flatMap((id) => {
      const item = byId.get(id);
      if (!item || seen.has(id)) return [];
      seen.add(id);
      return [item];
    });
    return { ...group, assignments };
  }).filter((group) => group.assignments.length > 0);
  return { grouped, standalone: [...byId.values()].filter((item) => !seen.has(item.id)) };
}

export function TrainingRow({ item, now, groupName, showTrainer, trainerView, open }: {
  item: Assignment; now: number; groupName?: string; showTrainer?: boolean; trainerView?: boolean; open: () => void;
}) {
  const action = trainerView ? item.status === "awaiting_confirmation" ? "Waiting for employee" : "View details"
    : item.status === "awaiting_confirmation" ? "Confirm"
    : item.status === "available" && item.parentId === null ? "Review training"
    : ["available", "disputed"].includes(item.status) ? "Waiting for trainer" : "View details";
  return <button type="button" className={`training-compact-row${!trainerView && item.status === "awaiting_confirmation" ? " needs-confirmation" : ""}`} onClick={open}>
    <span className="training-row-main"><strong>{groupName ? shortName(item.trainingName, groupName) : item.trainingName}</strong>
      <span className="training-row-meta"><span className={`training-status training-status-${item.status}`}>
        {trainerView && item.status === "awaiting_confirmation" ? "Awaiting confirmation" : statusLabels[item.status]}</span>
        {item.status === "locked" ? <span>Unlocks after trainer completes training</span>
          : item.deadlineAt && item.status !== "completed" && <span className={Date.parse(item.deadlineAt) < now ? "training-relative-overdue" : ""}>
            {formatTaskCountdown(Date.parse(item.deadlineAt), now)}</span>}
        {showTrainer && item.parentId !== null && <span>Trainer: {item.trainerName}</span>}
      </span>
    </span><span className="training-row-action">{action}</span>
  </button>;
}

export function TrainingGroupRows({ items, groups, userId, include, renderRow }: {
  items: Assignment[]; groups: Group[]; userId: number;
  include: (item: Assignment) => boolean;
  renderRow: (item: Assignment, groupName?: string, showTrainer?: boolean) => ReactNode;
}) {
  const { grouped, standalone } = groupTrainingAssignments(items, groups, userId);
  const visibleGroups = grouped.map((group) => ({ ...group, visible: group.assignments.filter(include).sort((a, b) => priority(a) - priority(b)) }))
    .filter((group) => group.visible.length > 0)
    .sort((a, b) => priority(a.visible[0]) - priority(b.visible[0]) || a.name.localeCompare(b.name));
  const visibleStandalone = standalone.filter(include).sort((a, b) => priority(a) - priority(b));
  const standaloneFirst = visibleStandalone.length > 0 && visibleGroups.length > 0 &&
    priority(visibleStandalone[0]) < priority(visibleGroups[0].visible[0]);
  const standaloneSection = visibleStandalone.length > 0 && <section className="training-standalone">
    <h3>Standalone training</h3><div className="training-compact-list">{visibleStandalone.map((item) =>
      <div key={item.id}>{renderRow(item)}</div>)}</div>
  </section>;
  return <>
    {standaloneFirst && standaloneSection}
    {visibleGroups.map((group) => {
      const completed = group.assignments.filter((item) => item.status === "completed").length;
      const outstanding = group.assignments.filter((item) => !["completed", "exempt", "cancelled"].includes(item.status)).length;
      const trainer = group.assignments[0];
      const sharedTrainer = trainer.parentId !== null && group.assignments.every((item) => item.parentId !== null && item.trainerId === trainer.trainerId);
      const color = getTeamColor(group.color);
      return <details className="training-learning-group" key={group.id} open>
        <summary><span className="training-group-icon" style={{ color, backgroundColor: `${color}1a` }}>
          {createElement(getTeamIcon(group.icon), { size: 19, "aria-hidden": true })}</span>
          <span className="training-learning-group-heading"><strong>{group.name}</strong>
            <small>{group.assignments.length} trainings · {completed} completed · {outstanding} outstanding
              {sharedTrainer && ` · Trainer: ${trainer.trainerName}`}</small>
            <progress value={completed} max={group.assignments.length} aria-label={`${group.name} progress`} />
          </span><ChevronDown size={17} aria-hidden="true" /></summary>
        <div className="training-compact-list">{group.visible.map((item) =>
          <div key={item.id}>{renderRow(item, group.name, !sharedTrainer)}</div>)}</div>
      </details>;
    })}
    {!standaloneFirst && standaloneSection}
    {!visibleGroups.length && !visibleStandalone.length && <p className="training-empty">No training in this view.</p>}
  </>;
}

export function MyLearning({ assignments, groups, actorId, timezone, now, pending, action, initialAssignment = null }: {
  assignments: Assignment[]; groups: Group[]; actorId: number; timezone: string; now: number; pending: boolean;
  action: (operation: string, ids: number[], title: string, description: string) => void;
  initialAssignment?: number | null;
}) {
  const [filter, setFilter] = useState<Filter>("outstanding");
  const [selectedId, setSelectedId] = useState<number | null>(() =>
    assignments.some((item) => item.id === initialAssignment && item.userId === actorId) ? initialAssignment : null);
  const selected = assignments.find((item) => item.id === selectedId);
  const associatedGroups = groups.filter((group) => group.userId === actorId && selected && group.assignmentIds.includes(selected.id));
  const ready = assignments.filter((item) => item.status === "awaiting_confirmation" ||
    (item.status === "available" && item.parentId === null)).length;
  const remaining = assignments.filter((item) => item.status === "locked" || item.status === "disputed" ||
    (item.status === "available" && item.parentId !== null)).length;
  const completed = assignments.filter((item) => item.status === "completed").length;
  const include = (item: Assignment) => filter === "completed" ? item.status === "completed"
    : filter === "upcoming" ? item.status === "locked" : ["available", "awaiting_confirmation", "disputed"].includes(item.status);
  return <section className="training-section training-learning-section">
    <div className="training-summary"><span><strong>{ready}</strong> ready to confirm</span>
      <span><strong>{remaining}</strong> remaining to learn</span><span><strong>{completed}</strong> completed</span></div>
    <div className="training-subtabs" aria-label="My learning views">
      {(["outstanding", "upcoming", "completed"] as const).map((view) => <button key={view} type="button"
        aria-pressed={filter === view} onClick={() => setFilter(view)}>{{ outstanding: "Outstanding", upcoming: "Upcoming", completed: "Completed" }[view]}</button>)}
    </div>
    <TrainingGroupRows items={assignments} groups={groups} userId={actorId} include={include}
      renderRow={(item, groupName, showTrainer) => <TrainingRow item={item} now={now} groupName={groupName}
        showTrainer={showTrainer} open={() => setSelectedId(item.id)} />} />
    <TeamDialog open={selected !== undefined} title={selected?.trainingName ?? "Training details"} onClose={() => setSelectedId(null)}>
      {selected && <div className="training-detail-dialog">
        {associatedGroups.length > 0 && <p>Group: {associatedGroups.map((group) => group.name).join(", ")}</p>}
        <div className="training-detail-trainer"><span className="training-avatar">{initials(selected.trainerName)}</span>
          <span><strong>{selected.trainerName}</strong>{selected.trainerRole && <RoleBadge name={selected.trainerRole} />}</span></div>
        <p><span className={`training-status training-status-${selected.status}`}>{statusLabels[selected.status]}</span></p>
        <p>{selected.status === "locked" ? "Unlocks after your trainer completes this training. The deadline starts when it unlocks."
          : selected.deadlineAt ? `Due ${new Intl.DateTimeFormat("en-US", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(new Date(selected.deadlineAt))}` : "No deadline"}</p>
        <h3>Instructions</h3><p className="training-instructions">{selected.instructions || "No instructions provided."}</p>
        <h3>Learning resources</h3>{selected.materials.length ? <ul className="training-materials">{selected.materials.map((material) =>
          <li key={material.id}><a href={material.url} target="_blank" rel="noopener noreferrer">{material.label} ↗</a></li>)}</ul> : <p className="training-muted">No resources attached.</p>}
        <div className="training-actions">
          {selected.parentId === null && selected.status === "available" && <button type="button" className="button-primary" disabled={pending}
            onClick={() => action("ready", [selected.id], "Confirm readiness?", "Confirm you completed the training and are ready to teach your direct reports.")}>Confirm readiness to teach</button>}
          {selected.parentId !== null && selected.status === "awaiting_confirmation" && <>
            <button type="button" className="button-primary" disabled={pending}
              onClick={() => action("confirm", [selected.id], "Confirm training?", "Confirm that you received and completed this training.")}>Confirm Training Received</button>
            <button type="button" className="button-outline" disabled={pending}
              onClick={() => action("dispute", [selected.id], "Report training not received?", "This flags the trainer's claim for review.")}>I Haven&apos;t Received This Training</button>
          </>}
        </div>
      </div>}
    </TeamDialog>
  </section>;
}
