"use client";

import { BrushCleaning, ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { assignedTaskAction } from "@/app/actions/assigned-tasks";
import { AssignedTaskDetail, taskDate, taskHasInspectionIssue, taskPriority, taskStatus, type AssignedTask } from "@/components/assigned-task-detail";
import { AssignedTaskEditor } from "@/components/assigned-task-editor";
import { AssignedTaskScheduleEditor } from "@/components/assigned-task-schedule-editor";
import { CleaningPoolSection } from "@/components/cleaning-pool";
import { MissedTasks } from "@/components/missed-tasks";
import { useConfirmation } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { usePermissions } from "@/components/permission-context";
import { RoleBadge } from "@/components/role-badge";
import { RewardDisplay } from "@/components/reward-display";
import { TaskTeam } from "@/components/task-team";
import { TeamDialog } from "@/components/team-dialog";
import { TaskCountdown } from "@/components/task-countdown";
import { crewTaskStatistics, taskActionable, taskOverdue } from "@/lib/assigned-task-notifications";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";
import type { CleaningPool } from "@/lib/cleaning-pool";
import type { PermissionKey } from "@/lib/permission-keys";
import "./assigned-tasks.css";

function TaskCard({ task, timezone, now, open }: { task: AssignedTask; timezone: string; now: number; open: () => void }) {
  const upcoming = [1, 2, 4].includes(task.status) && new Date(task.availableAt).getTime() > now;
  const action = !task.isMine || upcoming ? "View" : task.status === 4 ? "Fix submission" : task.status === 1 ? "Start"
    : task.status === 2 ? task.requiresPhoto ? "Submit evidence" : "Complete" : "View";
  return <button type="button" className="assigned-task-row" onClick={open}>
    <span className="assigned-task-main"><strong>{task.isOptional && <BrushCleaning size={15} aria-label="Optional cleaning" />} {task.name}</strong>
      <span className="assigned-task-meta">
        {task.isOptional && task.teamId && <span>{task.assigneeName} · Optional</span>}
        {task.isOptional && task.estimatedMinutes && <span>{task.estimatedMinutes} min</span>}
        {task.status === 7 && <span>Missed</span>}
        {task.checklist.length > 0 && <span>{task.checklist.filter((step) => step.completedAt !== null).length} of {task.checklist.length} steps completed</span>}
        {task.priority >= 2 && <span className="assigned-priority">{taskPriority(task.priority)}</span>}
        {upcoming ? <TaskCountdown target={task.availableAt} timezone={timezone} opening />
          : taskActionable(task, now) && task.dueAt && <TaskCountdown target={task.dueAt} timezone={timezone} />}
        <RewardDisplay applause={task.applausePoints} credits={task.crewCredits} compact />
      </span></span>
    {taskActionable(task, now) && task.isMine && <span className="assigned-row-action">{action}</span>}
  </button>;
}

function BonusCard({ task, timezone, canSubmit, open }: { task: AssignedTask; timezone: string; canSubmit: boolean; open: () => void }) {
  const completed = task.checklist.filter((step) => step.completedAt !== null).length;
  const label = !canSubmit ? "View details" : task.status === 1 ? "Start Task" : completed === task.checklist.length ? "Submit Task" : "Continue Task";
  return <button type="button" className="bonus-card" onClick={open}>
    <strong className="bonus-title">{task.name}</strong>
    <RewardDisplay applause={task.applausePoints} credits={task.crewCredits} />
    {task.teamId && <TaskTeam name={task.assigneeName} icon={task.teamIcon} color={task.teamColor} />}
    <span className="bonus-facts">{task.area && <span>{task.area}</span>}
      {task.estimatedMinutes && <span>{task.estimatedMinutes} min estimated</span>}
      {task.dueAt && <TaskCountdown target={task.dueAt} timezone={timezone} />}</span>
    {task.checklist.length > 0 && <span className="bonus-progress">
      <span>Checklist <strong>{completed}/{task.checklist.length}</strong></span>
      <progress value={completed} max={task.checklist.length} aria-label={`Checklist: ${completed} of ${task.checklist.length} completed`} />
    </span>}
    <span className="bonus-action">{label} <span aria-hidden="true">→</span></span>
  </button>;
}

export function AssignedTaskWorkspaceView({ data, cleaning, initialAssignment = null, initialView, initialCreate = false }: {
  data: AssignedTaskWorkspace; cleaning?: CleaningPool; initialAssignment?: number | null; initialView?: string; initialCreate?: boolean;
}) {
  const router = useRouter();
  const { workspace, displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const matches = !loading && workspace.current?.store.id === data.storeId && workspace.user.id === data.actorId;
  const canInitially = (permission: PermissionKey) => data.permissions.includes(permission) && displayPermissions.includes(permission);
  const can = (permission: PermissionKey) => matches && data.permissions.includes(permission) &&
    displayPermissions.includes(permission);
  const canCreate = can("tasks.create") && can("tasks.assign");
  const showCrew = can("tasks.view_subordinates") || can("tasks.view_all");
  const managementPermissions: PermissionKey[] = ["tasks.create", "tasks.assign", "tasks.view_all", "tasks.edit", "tasks.cancel",
    "tasks.exempt", "tasks.reassign", "tasks.override_deadline"];
  const showManagement = managementPermissions.some(can);
  const initialShowCrew = canInitially("tasks.view_subordinates") || canInitially("tasks.view_all");
  const initialShowManagement = managementPermissions.some(canInitially);
  const [tab, setTab] = useState<"mine" | "crew" | "manage">(
    initialView === "crew" && initialShowCrew ? "crew" : ["manage", "missed", "issues", "cleaning"].includes(initialView ?? "") && initialShowManagement ? "manage" : "mine");
  const [managementView, setManagementView] = useState<"tasks" | "missed" | "cleaning">(
    initialView === "missed" && initialShowManagement ? "missed" :
      initialView === "cleaning" && canInitially("tasks.create") && canInitially("tasks.assign") &&
        canInitially("tasks.assign_store") ? "cleaning" : "tasks");
  const [history, setHistory] = useState<"todo" | "upcoming" | "submitted" | "history">("todo");
  const [search, setSearch] = useState("");
  const [managementStatus, setManagementStatus] = useState(initialView === "issues" && initialShowManagement ? "all" : "active");
  const [managementPriority, setManagementPriority] = useState("all");
  const [inspectionFilter, setInspectionFilter] = useState(initialView === "issues" && initialShowManagement ? "issues" : "all");
  const [assignee, setAssignee] = useState("all");
  const [reportLeader, setReportLeader] = useState<number | null>(null);
  const [editing, setEditing] = useState<AssignedTask | "new" | null>(
    initialCreate && canInitially("tasks.create") && canInitially("tasks.assign") ? "new" : null);
  const [editingSchedule, setEditingSchedule] = useState<AssignedTaskWorkspace["recurrences"][number] | null>(null);
  const [selected, setSelected] = useState<AssignedTask | null>(() =>
    data.assignments.find((task) => task.id === initialAssignment) ?? null);
  const refreshedSelected = selected ? data.assignments.find((task) => task.id === selected.id) ?? null : null;
  const visibleSelected = !loading && refreshedSelected && (refreshedSelected.isMine ||
    (showManagement && refreshedSelected.inScope) ||
    (showCrew && refreshedSelected.userId !== null && data.directReports.some((person) => person.id === refreshedSelected.userId)))
    ? refreshedSelected : null;
  const liveSelected = visibleSelected?.isMine ? { ...visibleSelected, status: visibleSelected.myStatus } : visibleSelected;
  const [progress, setProgress] = useState<AssignedTask[] | null>(null);
  const [manage, setManage] = useState<{ task: AssignedTask; operation: "deadline" | "reopen_missed" | "reassign" | "exempt_member" |
    "reissue_missed" | "exempt_missed" | "cancel_missed" } | null>(null);
  const [newDue, setNewDue] = useState("");
  const [newPerson, setNewPerson] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const myTasks = data.assignments.filter((task) => task.isMine).map((task) => ({ ...task, status: task.myStatus }));
  useEffect(() => {
    const now = Date.now();
    const directReports = new Set(data.directReports.map((person) => person.id));
    const next = data.assignments.filter((task) =>
      (task.isMine && [1, 2, 4].includes(task.myStatus)) ||
      (showCrew && task.userId !== null && directReports.has(task.userId) && !task.teamId &&
        !task.isSharedStore && [1, 2, 4].includes(task.status)))
      .flatMap((task) => [new Date(task.availableAt).getTime(),
        ...(task.dueAt ? [new Date(task.dueAt).getTime()] : [])])
      .filter((value) => value > now).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const timer = window.setTimeout(() => router.refresh(), Math.min(next - now + 50, 2147483647));
    return () => window.clearTimeout(timer);
  }, [data.assignments, data.directReports, router, showCrew]);
  useEffect(() => {
    if (!data.assignments.some((task) => (task.isSharedStore || task.isRecurring) && task.isMine && [1, 2, 3, 4].includes(task.status))) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [data.assignments, router]);
  const actionable = myTasks.filter((task) => !task.isOptional && taskActionable(task, data.generatedAt) && can("tasks.submit") &&
    (!(task.teamId || task.isSharedStore) || can("tasks.complete_shared")));
  const crewNotices = crewTaskStatistics(data.assignments, data.directReports.map((person) => person.id), data.generatedAt);
  const reportNotices = crewTaskStatistics(data.assignments,
    [...data.directReports, ...data.reports].map((person) => person.id), data.generatedAt);
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: data.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const today = day(new Date());
  const dueToday = actionable.filter((task) => task.dueAt && day(new Date(task.dueAt)) === today);
  const sortedMine = [...myTasks].filter((task) => history === "todo" ? taskActionable(task, data.generatedAt)
    : history === "upcoming" ? [1, 2, 4].includes(task.status) && new Date(task.availableAt).getTime() > data.generatedAt
    : history === "submitted" ? task.status === 3 : [0, 5, 6, 7, 8].includes(task.status))
    .sort((a, b) => Number(taskActionable(b, data.generatedAt)) - Number(taskActionable(a, data.generatedAt)) || b.priority - a.priority ||
      (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) - (b.dueAt ? new Date(b.dueAt).getTime() : Infinity));
  const crew = reportLeader === null ? data.directReports : data.reports.filter((person) => person.leaderId === reportLeader);
  const crewTasks = (personId: number) => data.assignments.filter((task) => task.participantIds.includes(personId));
  const crewSummary = (personId: number) => {
    const tasks = crewTasks(personId).filter((task) => !task.teamId && !task.isSharedStore);
    const { overdue, outstanding } = reportNotices.byEmployee.get(personId) ?? { overdue: 0, outstanding: 0 };
    const awaiting = tasks.filter((task) => task.history.some((entry) => entry.submittedBy === personId && entry.canReview)).length;
    return overdue ? { label: `${overdue} overdue`, score: 3 } : awaiting ? { label: `${awaiting} to review`, score: 2 }
      : outstanding ? { label: `${outstanding} to do`, score: 1 } : { label: "All caught up", score: 0 };
  };
  const sortedCrew = [...crew].sort((a, b) => crewSummary(b.id).score - crewSummary(a.id).score || a.name.localeCompare(b.name));
  const groups = useMemo(() => {
    const result = new Map<number, AssignedTask[]>();
    for (const task of data.assignments) {
      const list = result.get(task.instanceId) ?? [];
      list.push(task);
      result.set(task.instanceId, list);
    }
    return [...result.values()];
  }, [data.assignments]);
  const assigneeOptions = [...new Map(data.assignments.map((task) => [
    task.isSharedStore ? "store:shared" : task.teamId ? `team:${task.teamId}` : `user:${task.userId}`, task.assigneeName,
  ])).entries()];
  const matchingGroups = groups.filter((tasks) => {
    const nameMatches = tasks[0].name.toLowerCase().includes(search.trim().toLowerCase());
    const priorityMatches = managementPriority === "all" || tasks[0].priority === Number(managementPriority);
    const relevant = tasks.filter((task) => (managementStatus === "all" || (managementStatus === "active"
      ? ![5, 6, 7, 8].includes(task.status) : managementStatus === "history"
        ? [5, 6, 7, 8].includes(task.status) : task.status === Number(managementStatus))) &&
      (assignee === "all" || assignee === (task.isSharedStore ? "store:shared" : task.teamId ? `team:${task.teamId}` : `user:${task.userId}`)));
    return nameMatches && priorityMatches && relevant.length > 0 &&
      (inspectionFilter === "all" || relevant.some(taskHasInspectionIssue));
  });
  async function action(value: Record<string, unknown>) {
    setError(""); setPending(true);
    try {
      const result = await assignedTaskAction(value);
      if (result.error || !result.success) { setError(result.error ?? "The task change failed."); return false; }
      setNotice(result.success); router.refresh(); return true;
    } catch (failure) {
      console.error("Task action failed:", failure);
      setError("Unable to reach the server. Try again."); return false;
    } finally { setPending(false); }
  }
  async function terminal(task: AssignedTask, operation: "cancel" | "exempt") {
    if (!await confirm({ title: `${operation === "cancel" ? "Cancel" : "Exempt"} ${task.assigneeName}?`,
      description: task.isSharedStore ? "This applies to the shared task for the entire store." : task.teamId ? "This applies to the whole collective team assignment." : "This stops the employee's outstanding task.",
      confirmLabel: operation === "cancel" ? "Cancel task" : "Exempt" })) return;
    if (await action({ operation, assignmentId: task.id, targetId: null, dueAt: null })) setSelected(null);
  }
  function closeDetails() { setSelected(null); setError(""); }
  if (!matches) return <p role="status">Loading tasks for the selected store…</p>;
  return <>
    {confirmationDialog}
    <PageHeading eyebrow="DAILY RHYTHM" title="Tasks" description="Keep work moving across your store."
      action={canCreate ? <button className="button-primary" type="button" onClick={() => { setError(""); setEditing("new"); }}><Plus size={17} /> Create task</button> : undefined} />
    {notice && <p className="assigned-toast" role="status">{notice}</p>}
    {error && !editing && !editingSchedule && !selected && !manage && <p className="assigned-error" role="alert">{error}</p>}
    <div className="assigned-tabs" role="tablist" aria-label="Task workspace">
      <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>My Tasks {actionable.length > 0 &&
        <span className={`assigned-badge${actionable.some((task) => taskOverdue(task, data.generatedAt)) ? " overdue" : ""}`}
          aria-label={`${actionable.length} personal task actions`}>{actionable.length}</span>}</button>
      {showCrew && <button role="tab" aria-selected={tab === "crew"} onClick={() => setTab("crew")}>My Crew {crewNotices.outstanding > 0 &&
        <span className={`assigned-badge${crewNotices.overdue ? " overdue" : ""}`}
          aria-label={`${crewNotices.outstanding} outstanding direct-report tasks${crewNotices.overdue ? `, ${crewNotices.overdue} overdue` : ""}`}>{crewNotices.outstanding}</span>}</button>}
      {showManagement && <button role="tab" aria-selected={tab === "manage"} onClick={() => setTab("manage")}>Task Management</button>}
    </div>
    {tab === "mine" && <section>
      <div className="assigned-summary"><span><strong>{actionable.length}</strong> outstanding</span><span><strong>{dueToday.length}</strong> due today</span></div>
      <div className="assigned-subtabs" aria-label="My task views">
        {(["todo", "upcoming", "submitted", "history"] as const).map((view) =>
          <button key={view} type="button" aria-pressed={history === view} onClick={() => setHistory(view)}>
            {{ todo: "To Do", upcoming: "Upcoming", submitted: "Submitted", history: "History" }[view]}</button>)}
      </div>
      {history === "todo" ? <>
        {sortedMine.some((task) => !task.isOptional) && <><h2>Required tasks</h2><div className="assigned-list">
          {sortedMine.filter((task) => !task.isOptional).map((task) => <TaskCard key={task.id} task={task} timezone={data.timezone} now={data.generatedAt} open={() => setSelected(task)} />)}
        </div></>}
        {sortedMine.some((task) => task.isOptional) && <><h2>Bonus Opportunities <small className="bonus-optional">Optional</small></h2><div className="bonus-grid">
          {sortedMine.filter((task) => task.isOptional).map((task) => <BonusCard key={task.id} task={task} timezone={data.timezone}
            canSubmit={can("tasks.submit") && (!(task.teamId || task.isSharedStore) || can("tasks.complete_shared"))}
            open={() => setSelected(task)} />)}
        </div></>}
      </> : <div className="assigned-list">{sortedMine.map((task) => <TaskCard key={task.id} task={task} timezone={data.timezone} now={data.generatedAt} open={() => setSelected(task)} />)}</div>}
      {!sortedMine.length && <p className="assigned-notice">{history === "todo" ? "You're all caught up!" : "No tasks in this view."}</p>}
    </section>}
    {tab === "crew" && showCrew && <section>
      <div className="assigned-toolbar"><label>Reporting level <select value={reportLeader ?? ""} onChange={(event) => setReportLeader(event.target.value ? Number(event.target.value) : null)}>
        <option value="">My direct reports</option>{data.reports.filter((person) => data.reports.some((child) => child.leaderId === person.id))
          .map((person) => <option key={person.id} value={person.id}>{person.name}&apos;s direct reports</option>)}</select></label></div>
      <div className="assigned-list">{sortedCrew.map((person) => <details className="assigned-crew-row" key={person.id}>
        <summary><span className="assigned-avatar">{person.name.slice(0, 1).toUpperCase()}</span>
          <span className="assigned-crew-name"><strong>{person.name}</strong> <RoleBadge name={person.role} /></span>
          <span className={`assigned-status${crewSummary(person.id).score === 3 ? " overdue" : crewSummary(person.id).score === 0 ? " complete" : ""}`}>{crewSummary(person.id).label}</span>
          <ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="assigned-crew-body">{crewTasks(person.id).filter((task) => ![5, 6, 7, 8].includes(task.status)).map((task) =>
          <TaskCard key={task.id} task={task} timezone={data.timezone} now={data.generatedAt} open={() => setSelected(task)} />)}
          {!crewTasks(person.id).some((task) => ![5, 6, 7, 8].includes(task.status)) && <p className="assigned-notice">No outstanding tasks.</p>}</div>
      </details>)}</div>
      {!sortedCrew.length && <p className="assigned-notice">No active direct reports at this level.</p>}
    </section>}
    {tab === "manage" && showManagement && <section>
      <div className="assigned-subtabs" aria-label="Task management views">
        <button type="button" aria-pressed={managementView === "tasks"} onClick={() => setManagementView("tasks")}>Assigned Tasks</button>
        <button type="button" aria-pressed={managementView === "missed"} onClick={() => setManagementView("missed")}>Missed</button>
        {canCreate && can("tasks.assign_store") && cleaning && <button type="button" aria-pressed={managementView === "cleaning"}
          onClick={() => setManagementView("cleaning")}>Cleaning Pool</button>}
      </div>
      {managementView === "missed" && <MissedTasks tasks={data.assignments} timezone={data.timezone}
        businessDayStart={data.businessDayStart} now={data.generatedAt} open={setSelected} />}
      {managementView === "cleaning" && canCreate && can("tasks.assign_store") && cleaning && (cleaning.installed
        ? <CleaningPoolSection pool={cleaning} teams={data.teams} timezone={data.timezone}
          canEdit={can("tasks.edit")} canApplause={can("points.award_applause")} canCredits={can("points.award_credits")}
          visibleTasks={data.assignments} openTask={setSelected} />
        : <p className="assigned-error">Cleaning Pool requires the cleaning pool migrations and scheduler.</p>)}
      {managementView === "tasks" && <>
      {can("tasks.edit") && data.recurrences.some((schedule) => schedule.status === "active") && !data.recurrenceReady &&
        <p className="assigned-error">The recurring task scheduler is unavailable. New occurrences will not be generated until it is restored.</p>}
      {can("tasks.edit") && data.recurrences.length > 0 && <section className="assigned-checklist-builder">
        <h2>Recurring Tasks</h2>
        <div className="assigned-list">{data.recurrences.map((schedule) => <article className="assigned-card" key={schedule.id}>
          <div className="assigned-card-heading"><div><h3>{schedule.name}</h3>
            <p>{schedule.audience} · {schedule.status}</p></div>
            {schedule.status !== "ended" && <details className="assigned-menu"><summary aria-label={`Manage schedule for ${schedule.name}`}>•••</summary><div>
              <button type="button" disabled={pending} onClick={() => { setError(""); setEditingSchedule(schedule); }}>Edit schedule</button>
              <button type="button" disabled={pending} onClick={() => void action({
                operation: schedule.status === "active" ? "pause_schedule" : "resume_schedule", scheduleId: schedule.id,
              })}>{schedule.status === "active" ? "Pause" : "Resume"}</button>
              <button type="button" disabled={pending} onClick={() => void (async () => {
                if (await confirm({ title: "End this schedule?", description: "Future occurrences will be cancelled. Previous task history is preserved.", confirmLabel: "End schedule" }))
                  await action({ operation: "end_schedule", scheduleId: schedule.id });
              })()}>End schedule</button>
            </div></details>}</div>
          <p>Every {schedule.frequency} {schedule.unit}{schedule.frequency === 1 ? "" : "s"}
            {schedule.unit === "week" && ` · ${schedule.weekdays.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")}`}</p>
          <p>Opens {schedule.start_mode === "business" ? "at business day start" : schedule.open_time} · Due {schedule.end_mode === "business" ? "at business day end" : schedule.end_time}
            {schedule.unit === "hour" && ` · ${schedule.allowance} minutes per occurrence`}</p>
          {schedule.status === "active" && schedule.next_occurrence && <p>Next occurrence: {taskDate(schedule.next_occurrence, data.timezone)}</p>}
          {schedule.needs_attention && <p className="assigned-error">This schedule needs attention. Check the creator&apos;s permissions and assigned teams.</p>}
        </article>)}</div>
      </section>}
      <div className="assigned-toolbar"><input aria-label="Search tasks" placeholder="Search tasks" value={search} onChange={(event) => setSearch(event.target.value)} />
        <label>Category <select aria-label="Category"><option>Assigned Tasks</option></select></label>
        <label>Status <select value={managementStatus} onChange={(event) => setManagementStatus(event.target.value)}>
          <option value="active">Active</option><option value="history">History</option><option value="all">All</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>{taskStatus(value)}</option>)}</select></label>
        <label>Priority <select value={managementPriority} onChange={(event) => setManagementPriority(event.target.value)}>
          <option value="all">All</option>{[0, 1, 2, 3].map((value) => <option key={value} value={value}>{taskPriority(value)}</option>)}</select></label>
        <label>Inspections <select value={inspectionFilter} onChange={(event) => setInspectionFilter(event.target.value)}>
          <option value="all">All</option><option value="issues">Containing issues</option></select></label>
        <label>Assignee <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
          <option value="all">All</option>{assigneeOptions.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      </div>
      <div className="assigned-list">{matchingGroups.map((tasks) => {
        const applicable = tasks.filter((task) => ![6, 8].includes(task.status));
        const done = applicable.filter((task) => task.status === 5).length;
        return <article className="assigned-card" key={tasks[0].instanceId}>
          <div className="assigned-card-heading"><div><h3>{tasks[0].name}</h3><p>Assigned task · {taskPriority(tasks[0].priority)} priority</p></div>
            <details className="assigned-menu"><summary aria-label={`Manage ${tasks[0].name}`}>•••</summary><div>
              <button type="button" onClick={() => setSelected(tasks[0])}>View details</button>
              {can("tasks.edit") && tasks.every((task) => task.inScope) && <button type="button" onClick={() => { setError(""); setEditing(tasks[0]); }}>Edit</button>}
              {can("tasks.cancel") && tasks.every((task) => task.inScope) && tasks.some((task) => [1, 2, 3, 4].includes(task.status)) &&
                <button type="button" disabled={pending} onClick={() => void (async () => {
                  if (await confirm({ title: "Cancel this task?", description: "All outstanding assignments will be cancelled; completed history is preserved.", confirmLabel: "Cancel task" }))
                    await action({ operation: "cancel_task", instanceId: tasks[0].instanceId });
                })()}>Cancel task</button>}
            </div></details></div>
          <p>Visible progress: {done} of {applicable.length} completed</p><progress value={done} max={Math.max(1, applicable.length)} />
          <div className="assigned-card-actions"><button type="button" className="button-outline" onClick={() => setProgress(tasks)}>View progress</button></div>
        </article>;
      })}</div>
      {!matchingGroups.length && <p className="assigned-notice">No tasks match these filters.</p>}
      </>}
    </section>}
    <TeamDialog open={progress !== null} title={progress?.[0]?.name ?? "Task progress"} wide onClose={() => setProgress(null)}>
      {progress && <div className="assigned-list">{progress.map((task) => <button key={task.id} type="button" className="assigned-progress-row"
        onClick={() => { setProgress(null); setSelected(task); }}><span>{task.assigneeName}</span><span>{taskStatus(task.status)}</span></button>)}</div>}
    </TeamDialog>
    <TeamDialog open={editing !== null && (editing === "new" ? canCreate : can("tasks.edit"))} title={editing === "new" ? "Create task" : "Edit task"} wide onClose={() => !pending && setEditing(null)}>
      {editing && <>{error && <p className="assigned-error" role="alert">{error}</p>}
        <AssignedTaskEditor key={editing === "new" ? "new" : editing.id} data={data} task={editing === "new" ? null : editing} pending={pending}
          submit={(value) => void action(value).then((success) => { if (success) setEditing(null); })} close={() => setEditing(null)} /></>}
    </TeamDialog>
    <TeamDialog open={editingSchedule !== null} title="Edit recurring schedule" wide onClose={() => !pending && setEditingSchedule(null)}>
      {editingSchedule && <>{error && <p className="assigned-error" role="alert">{error}</p>}
        <AssignedTaskScheduleEditor key={editingSchedule.id} schedule={editingSchedule} timezone={data.timezone} pending={pending}
          submit={(value) => void action(value).then((success) => { if (success) setEditingSchedule(null); })} /></>}
    </TeamDialog>
    <TeamDialog open={liveSelected !== null} title={liveSelected?.name ?? "Task"} wide back className="task-detail-dialog" onClose={closeDetails}>
      {liveSelected && <>{error && <p className="assigned-error" role="alert">{error}</p>}
        <AssignedTaskDetail key={liveSelected.id} task={liveSelected} timezone={data.timezone}
          canSubmit={can("tasks.submit") && (!(liveSelected.teamId || liveSelected.isSharedStore) || can("tasks.complete_shared"))}
          pending={pending} completed={() => { setSelected(null); setNotice("Task updated."); router.refresh(); }} />
        {liveSelected.inScope && [1, 2, 3, 4].includes(liveSelected.status) && <div className="assigned-card-actions">
          {can("tasks.cancel") && <button className="button-outline" type="button" disabled={pending} onClick={() => void terminal(liveSelected, "cancel")}>Cancel assignment</button>}
          {can("tasks.exempt") && <button className="button-outline" type="button" disabled={pending} onClick={() => void terminal(liveSelected, "exempt")}>{liveSelected.isSharedStore ? "Exempt store task" : liveSelected.teamId ? "Exempt team" : "Exempt employee"}</button>}
          {liveSelected.teamId && liveSelected.teamRecipients.length > 0 && can("tasks.exempt") && <button className="button-outline" type="button"
            onClick={() => { setNewPerson(""); setManage({ task: liveSelected, operation: "exempt_member" }); }}>Exempt a team member</button>}
          {liveSelected.status !== 3 && can("tasks.override_deadline") && <button className="button-outline" type="button" onClick={() => { setNewDue(""); setManage({ task: liveSelected, operation: "deadline" }); }}>Extend deadline</button>}
          {liveSelected.status !== 3 && !liveSelected.isSharedStore && can("tasks.reassign") && <button className="button-outline" type="button" onClick={() => { setNewPerson(""); setManage({ task: liveSelected, operation: "reassign" }); }}>Reassign</button>}
        </div>}
        {liveSelected.inScope && liveSelected.status === 7 && <div className="assigned-card-actions">
          {can("tasks.override_deadline") && <button className="button-outline" type="button"
            onClick={() => { setNewDue(""); setManage({ task: liveSelected, operation: "reopen_missed" }); }}>Reopen missed task</button>}
          {canCreate && !liveSelected.isOptional && <button className="button-outline" type="button"
            onClick={() => { setNewDue(""); setReason(""); setManage({ task: liveSelected, operation: "reissue_missed" }); }}>Reissue</button>}
          {can("tasks.exempt") && <button className="button-outline" type="button"
            onClick={() => { setReason(""); setManage({ task: liveSelected, operation: "exempt_missed" }); }}>Record exemption</button>}
          {can("tasks.cancel") && <button className="button-outline" type="button"
            onClick={() => { setReason(""); setManage({ task: liveSelected, operation: "cancel_missed" }); }}>Record cancellation</button>}
        </div>}
      </>}
    </TeamDialog>
    <TeamDialog open={manage !== null} title={manage?.operation === "deadline" ? "Extend deadline" : manage?.operation === "reopen_missed" ? "Reopen missed task"
      : manage?.operation === "reissue_missed" ? "Reissue missed task" : manage?.operation === "exempt_missed" ? "Record exemption"
        : manage?.operation === "cancel_missed" ? "Record cancellation"
      : manage?.operation === "exempt_member" ? "Exempt team member" : "Reassign task"} onClose={() => !pending && setManage(null)}>
      {manage && <form className="assigned-form" onSubmit={(event) => {
        event.preventDefault();
        const due = new Date(newDue);
        if ((manage.operation === "deadline" || manage.operation === "reopen_missed" || manage.operation === "reissue_missed") &&
          (!newDue || Number.isNaN(due.getTime()))) { setError("Choose a valid deadline."); return; }
        const missedAction = manage.operation === "reissue_missed" || manage.operation === "exempt_missed" || manage.operation === "cancel_missed";
        if (missedAction && !reason.trim()) { setError("Enter a reason."); return; }
        void action(missedAction ? { operation: "missed_action", assignmentId: manage.task.id,
          action: manage.operation.replace("_missed", ""), reason, dueLocal: manage.operation === "reissue_missed" ? newDue : null }
          : manage.operation === "reopen_missed" ? { operation: "reopen_missed", assignmentId: manage.task.id, dueLocal: newDue } : { operation: manage.operation, assignmentId: manage.task.id,
          targetId: manage.operation !== "deadline" ? Number(newPerson) : null,
          dueAt: manage.operation === "deadline" ? due.toISOString() : null }).then((success) => {
            if (success) { setManage(null); setSelected(null); }
          });
      }}>
        {error && <p className="assigned-error" role="alert">{error}</p>}
        {(manage.operation === "deadline" || manage.operation === "reopen_missed" || manage.operation === "reissue_missed") &&
          <label>New due date and time {manage.operation !== "deadline" && `(${data.timezone})`}<input type="datetime-local" value={newDue} required onChange={(event) => setNewDue(event.target.value)} /></label>}
        {(manage.operation === "reissue_missed" || manage.operation === "exempt_missed" || manage.operation === "cancel_missed") &&
          <label>Reason<textarea value={reason} maxLength={2000} required onChange={(event) => setReason(event.target.value)} /></label>}
        {(manage.operation === "reassign" || manage.operation === "exempt_member") && <label>{manage.operation === "reassign" && manage.task.teamId ? "Team" : "Employee"}<select value={newPerson} required onChange={(event) => setNewPerson(event.target.value)}>
            <option value="">Choose {manage.operation === "reassign" && manage.task.teamId ? "a team" : "an employee"}</option>{manage.operation === "exempt_member"
              ? manage.task.teamRecipients.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)
              : manage.task.teamId ? data.teams.filter((team) => team.id !== manage.task.teamId).map((team) =>
                <option key={team.id} value={team.id} disabled={!team.assignable}>{team.name}{team.assignable ? "" : " · Outside scope"}</option>)
              : data.people.filter((person) => person.id !== manage.task.userId).map((person) =>
                <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>}
        <button className="button-primary" disabled={pending}>Save</button>
      </form>}
    </TeamDialog>
  </>;
}
