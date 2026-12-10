"use client";

import { useState } from "react";
import { taskDate, type AssignedTask } from "@/components/assigned-task-detail";

export function MissedTasks({ tasks, timezone, businessDayStart, now, open }: {
  tasks: AssignedTask[]; timezone: string; businessDayStart: string | null; now: number; open: (task: AssignedTask) => void;
}) {
  const [query, setQuery] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [type, setType] = useState("all");
  const [category, setCategory] = useState("mandatory");
  const [recurrence, setRecurrence] = useState("all");
  const calendarDate = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(now));
  const businessDate = new Date(`${calendarDate}T12:00:00Z`);
  if (businessDayStart && clock < businessDayStart.slice(0, 8)) businessDate.setUTCDate(businessDate.getUTCDate() - 1);
  const date = businessDate.toISOString().slice(0, 10);
  const week = new Date(`${date}T12:00:00Z`);
  week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
  const weekStart = week.toISOString().slice(0, 10);
  const missed = tasks.filter((task) => task.status === 7);
  const mandatory = tasks.filter((task) => !task.isOptional && [5, 7].includes(task.status));
  const completed = mandatory.filter((task) => task.status === 5).length;
  const assigneeKey = (task: AssignedTask) => task.isSharedStore ? "store" : task.teamId ? `team:${task.teamId}` : `user:${task.userId}`;
  const options = [...new Map(missed.map((task) => [assigneeKey(task), task.assigneeName])).entries()];
  const filtered = missed.filter((task) => task.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!start || (task.businessDate !== null && task.businessDate >= start)) &&
    (!end || (task.businessDate !== null && task.businessDate <= end)) &&
    (assignee === "all" || assigneeKey(task) === assignee) &&
    (type === "all" || type === (task.isSharedStore ? "store" : task.teamId ? "team" : "individual")) &&
    (category === "all" || (category === "optional") === task.isOptional) &&
    (recurrence === "all" || (recurrence === "recurring") === task.isRecurring));
  return <section>
    <div className="assigned-summary">
      <span><strong>{missed.filter((task) => !task.isOptional && task.businessDate === date).length}</strong> missed today</span>
      <span><strong>{missed.filter((task) => !task.isOptional && task.businessDate !== null && task.businessDate >= weekStart && task.businessDate <= date).length}</strong> missed this week</span>
      <span><strong>{mandatory.length ? Math.floor(completed / mandatory.length * 100) : 0}%</strong> completion in visible history</span>
    </div>
    <div className="assigned-toolbar">
      <input type="search" aria-label="Search missed tasks" placeholder="Search missed tasks" value={query} onChange={(event) => setQuery(event.target.value)} />
      <label>From <input type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label>To <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
      <label>Assignee <select value={assignee} onChange={(event) => setAssignee(event.target.value)}><option value="all">All</option>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>Assignment <select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="all">All</option><option value="individual">Employee</option><option value="team">Team</option><option value="store">Store</option></select></label>
      <label>Category <select value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="mandatory">Required</option><option value="optional">Optional cleaning</option><option value="all">All</option></select></label>
      <label>Repeat <select value={recurrence} onChange={(event) => setRecurrence(event.target.value)}>
        <option value="all">All</option><option value="recurring">Recurring</option><option value="once">One time</option></select></label>
    </div>
    <div className="assigned-list">{filtered.map((task) => <button key={task.id} type="button" className="assigned-task-row" onClick={() => open(task)}>
      <span className="assigned-task-main"><strong>{task.name}</strong><span className="assigned-task-meta">
        <span>{task.assigneeName}</span><span>{task.businessDate ?? "Business date unavailable"}</span>
        <span>Original due {taskDate(task.originalDueAt ?? task.dueAt, timezone)}</span>
        {task.checklist.length > 0 && <span>{task.checklist.filter((step) => step.completedAt).length} of {task.checklist.length} steps</span>}
        <span>Missed</span>
      </span></span></button>)}</div>
    {!filtered.length && <p className="assigned-notice">No missed tasks match these filters.</p>}
  </section>;
}
