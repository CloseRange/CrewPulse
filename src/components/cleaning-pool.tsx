"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { cleaningPoolAction } from "@/app/actions/cleaning-pool";
import { taskStatus, type AssignedTask } from "@/components/assigned-task-detail";
import { RewardDisplay } from "@/components/reward-display";
import { TaskTeam } from "@/components/task-team";
import { TaskChecklistEditor } from "@/components/task-checklist-editor";
import { TeamDialog } from "@/components/team-dialog";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";
import type { CleaningPool } from "@/lib/cleaning-pool";

type Pool = Extract<NonNullable<CleaningPool>, { installed: true }>;
type Definition = Pool["tasks"][number];
type Assignment = Pool["assignments"][number];

export function CleaningPoolSection({ pool, teams, timezone, canEdit, canApplause, canCredits, visibleTasks, openTask }: {
  pool: Pool; teams: AssignedTaskWorkspace["teams"]; timezone: string;
  canEdit: boolean; canApplause: boolean; canCredits: boolean;
  visibleTasks: AssignedTask[]; openTask: (task: AssignedTask) => void;
}) {
  const router = useRouter();
  const [view, setView] = useState<"pool" | "today" | "history" | "settings">("pool");
  const [query, setQuery] = useState("");
  const [availability, setAvailability] = useState("all");
  const [date, setDate] = useState(pool.businessDate);
  const [details, setDetails] = useState<Definition | null>(null);
  const [editing, setEditing] = useState<Definition | "new" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assignment, setAssignment] = useState<{ task?: Definition; replace?: Assignment } | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(value: Record<string, unknown>) {
    setError(""); setMessage(""); setPending(true);
    try {
      const result = await cleaningPoolAction(value);
      if (result.error || !result.success) { setError(result.error ?? "The change failed."); return false; }
      setMessage(result.success);
      router.refresh();
      return true;
    } catch (failure) {
      console.error("Cleaning pool action failed:", failure);
      setError("Unable to reach the server. Try again.");
      return false;
    } finally { setPending(false); }
  }
  const today = pool.assignments.filter((item) => item.businessDate === pool.businessDate);
  const shown = pool.assignments.filter((item) => view === "today"
    ? item.businessDate === date : item.businessDate !== pool.businessDate || [5, 6, 7, 8].includes(item.status));
  const groups = pool.teams.filter((team) => (date === pool.businessDate && team.active) || shown.some((item) => item.teamId === team.id))
    .map((team) => ({ ...team, assignments: shown.filter((item) => item.teamId === team.id) }));
  for (const item of shown) {
    if (!groups.some((group) => group.id === item.teamId)) groups.push({ id: item.teamId, name: item.teamName,
      icon: null, color: null, active: false, assignments: shown.filter((entry) => entry.teamId === item.teamId) });
  }
  const statusLabel = (status: number) => status === 1 ? "Not Started" : status === 3 ? "Awaiting Review" : taskStatus(status);
  const libraryStatus = (task: Definition) => !task.active ? "Inactive" : task.availability === "Assigned today" ||
    task.availability === "Active assignment" ? "Assigned" : task.availability === "Available" && task.missedCount > 0
      ? "Priority Increased" : task.availability;
  return <section className="cleaning-pool">
    <div className="assigned-checklist-heading"><h2>Cleaning Pool</h2>
      <button className="button-primary" type="button" onClick={() => { setError(""); setEditing("new"); }}>Add Cleaning Task</button></div>
    <div className="assigned-subtabs" aria-label="Cleaning pool views">
      {([["pool", "Task Pool"], ["today", "Today's Assignments"], ["history", "History"], ["settings", "Settings"]] as const)
        .map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>{label}</button>)}
    </div>
    {message && <p className="assigned-toast" role="status">{message}</p>}
    {error && !editing && !settingsOpen && !assignment && <p className="assigned-error" role="alert">{error}</p>}
    {!pool.schedulerReady && <p className="assigned-error">The cleaning scheduler is not running. Automatic assignments are unavailable.</p>}
    {view === "pool" && <>
      <div className="assigned-summary"><span><strong>{pool.tasks.length}</strong> pool tasks</span>
        <span><strong>{today.filter((item) => item.status !== 8).length}</strong> assigned today</span>
        <span><strong>{today.filter((item) => item.status === 5).length}</strong> completed today</span></div>
      <div className="assigned-toolbar"><input type="search" aria-label="Search cleaning tasks" placeholder="Search cleaning tasks"
        value={query} onChange={(event) => setQuery(event.target.value)} />
        <select aria-label="Filter cleaning availability" value={availability} onChange={(event) => setAvailability(event.target.value)}>
          {["all", "Available", "Assigned", "Cooldown", "Priority Increased", "Inactive", "Awaiting approval"].map((item) =>
            <option key={item} value={item}>{item === "all" ? "All statuses" : item}</option>)}</select></div>
      <div className="cleaning-library">{pool.tasks.filter((task) => `${task.name} ${task.area}`.toLowerCase().includes(query.trim().toLowerCase()) &&
        (availability === "all" || libraryStatus(task) === availability))
        .map((task) => <div className="cleaning-row" key={task.id}>
          <button type="button" className="cleaning-library-main" onClick={() => setDetails(task)}>
            <strong>{task.name}</strong><span className="cleaning-library-meta">{task.area && <span>{task.area}</span>}
              <RewardDisplay applause={task.applause} credits={task.credits} compact />
              <span className={`cleaning-status status-${libraryStatus(task).toLowerCase().replaceAll(" ", "-")}`}>
                {libraryStatus(task)}{task.availability === "Cooldown" && task.cooldownRemaining > 0 &&
                  ` · ${task.cooldownRemaining} ${task.cooldownRemaining === 1 ? "day" : "days"} left`}</span></span>
            {today.filter((item) => item.taskId === task.id && item.status !== 8).map((item) => {
              const team = pool.teams.find((entry) => entry.id === item.teamId);
              return <TaskTeam key={item.id} name={item.teamName} icon={team?.icon ?? null} color={team?.color ?? null} />;
            })}
          </button>
          <details className="assigned-menu"><summary aria-label={`Actions for ${task.name}`}>•••</summary><div>
            <button type="button" onClick={() => setDetails(task)}>Details</button>
            {canEdit && <button type="button" onClick={() => { setError(""); setEditing(task); }}>Edit</button>}
            <button type="button" disabled={!task.eligible} onClick={() => { setError(""); setAssignment({ task }); }}>Assign to team</button>
            {canEdit && <button type="button" disabled={pending} onClick={() => void submit({ operation: "save", taskId: task.id,
              ...task, active: !task.active })}>{task.active ? "Disable" : "Enable"}</button>}
          </div></details>
        </div>)}</div>
    </>}
    {view === "today" && <div className="cleaning-date-heading">
      <label>Business date <input type="date" value={date} max={pool.businessDate} onChange={(event) => setDate(event.target.value)} /></label>
      <strong>{date === pool.businessDate ? "Today" : "Historical assignments"} · {date}</strong>
      <details className="assigned-menu"><summary aria-label="Assignment management actions">•••</summary><div>
        <button type="button" disabled={pending} onClick={() => void submit({ operation: "generate" })}>Generate Today&apos;s Assignments</button>
      </div></details>
    </div>}
    {view === "history" && <div className="assigned-summary"><span><strong>{shown.filter((item) => item.status === 5).length}</strong> completed</span>
      <span><strong>{shown.filter((item) => item.status === 7).length}</strong> missed</span></div>}
    {(view === "today" || view === "history") && <div className="cleaning-teams">
      {(view === "today" ? groups : [{ id: 0, name: "", icon: null, color: null, active: true, assignments: shown }]).map((group) =>
        <section className="cleaning-team-card" key={group.id}>
          {group.name && <header><TaskTeam name={group.name} icon={group.icon} color={group.color} />
            <span>{group.assignments.filter((item) => item.status === 5).length}/{group.assignments.filter((item) => item.status !== 8).length} completed</span></header>}
          {group.name && group.assignments.some((item) => item.status !== 8) && <progress max={group.assignments.filter((item) => item.status !== 8).length}
            value={group.assignments.filter((item) => item.status === 5).length} aria-label={`${group.name} completion`} />}
          {group.assignments.map((item) => {
            const task = visibleTasks.find((entry) => entry.id === item.id);
            return <div className="cleaning-assignment" key={item.id}>
              {task ? <button className="cleaning-assignment-main" type="button" onClick={() => openTask(task)}>
                <strong>{item.name}</strong><span>{item.totalSteps > 0 && `${item.completedSteps}/${item.totalSteps} steps`}
                  {view === "history" && ` ${item.teamName} · ${item.businessDate}`}</span>
              </button> : <div className="cleaning-assignment-main"><strong>{item.name}</strong>
                <span>{item.totalSteps > 0 && `${item.completedSteps}/${item.totalSteps} steps`}
                  {view === "history" && ` ${item.teamName} · ${item.businessDate}`}</span></div>}
              <RewardDisplay applause={item.applause} credits={item.credits} compact />
              <span className={`cleaning-status status-${item.status}`}>{statusLabel(item.status)}</span>
              {view === "today" && date === pool.businessDate && item.status === 1 && <details className="assigned-menu">
                <summary aria-label={`Actions for ${item.name}`}>•••</summary><div>
                  <button type="button" onClick={() => { setError(""); setAssignment({ replace: item }); }}>Replace</button>
                </div></details>}
            </div>;
          })}
          {!group.assignments.length && <p className="assigned-notice">{date === pool.businessDate && !pool.settings?.enabled
            ? "Automatic assignments are paused; none assigned to this team." : "No assignments for this team on this business day."}</p>}
        </section>)}
      {!shown.length && (view === "history" || !groups.length) && <p className="assigned-notice">No cleaning assignments in this view.</p>}
    </div>}
    {view === "settings" && <div className="cleaning-settings">
      <p>{pool.settings?.enabled ? "Automatic assignments enabled" : "Automatic assignments paused"} · {pool.settings?.tasksPerTeam ?? 3} per team</p>
      <p>Opens {pool.settings?.availableTime?.slice(0, 5) ?? "at business day start"} · Due {pool.settings?.deadlineTime?.slice(0, 5) ?? "at business day end"} ({timezone})</p>
      {pool.settings?.lastError && <p className="assigned-error">Automatic generation failed: {pool.settings.lastError}</p>}
      <button type="button" className="button-outline" onClick={() => { setError(""); setSettingsOpen(true); }}>Edit settings</button>
    </div>}
    <TeamDialog open={details !== null} title={details?.name ?? "Cleaning task"} onClose={() => setDetails(null)}>
      {details && <div className="assigned-detail"><span className="cleaning-status">{libraryStatus(details)}</span>
        <RewardDisplay applause={details.applause} credits={details.credits} />
        <p>{details.area} · {details.minutes} min estimated</p>
        <p>{details.instructions || "No instructions provided."}</p>
        <p>{details.steps.length} checklist steps · {details.cooldown} day cooldown</p>
        <p>{details.missedCount} missed since last completion</p>
        {canEdit && <button type="button" className="button-outline" onClick={() => { setDetails(null); setEditing(details); }}>Edit task</button>}
      </div>}
    </TeamDialog>
    <TeamDialog open={editing !== null} title={editing === "new" ? "Add Cleaning Task" : "Edit Cleaning Task"} wide onClose={() => !pending && setEditing(null)}>
      {editing && <CleaningTaskForm key={editing === "new" ? "new" : editing.id}
        task={editing === "new" ? null : editing} defaultApplause={canApplause ? pool.settings?.defaultApplause ?? 0 : 0}
        defaultCooldown={pool.settings?.defaultCooldown ?? 0} pending={pending} error={error}
        canApplause={canApplause} canCredits={canCredits} close={() => setEditing(null)}
        save={(value) => void submit(value).then((success) => { if (success) setEditing(null); })} />}
    </TeamDialog>
    <TeamDialog open={settingsOpen} title="Cleaning Pool Settings" onClose={() => !pending && setSettingsOpen(false)}>
      {settingsOpen && <CleaningSettingsForm settings={pool.settings} pending={pending} error={error} canApplause={canApplause}
        close={() => setSettingsOpen(false)} save={(value) => void submit(value).then((success) => { if (success) setSettingsOpen(false); })} />}
    </TeamDialog>
    <TeamDialog open={assignment !== null} title={assignment?.replace ? "Replace cleaning task" : "Assign cleaning task"} onClose={() => !pending && setAssignment(null)}>
      {assignment && <form className="assigned-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const taskId = assignment.task?.id ?? Number(form.get("taskId"));
        const value = assignment.replace ? { operation: "replace", assignmentId: assignment.replace.id, taskId }
          : { operation: "assign", teamId: Number(form.get("teamId")), taskId };
        void submit(value).then((success) => { if (success) setAssignment(null); });
      }}>
        {error && <p className="assigned-error" role="alert">{error}</p>}
        {assignment.replace ? <label>Replacement task<select name="taskId" required defaultValue=""><option value="">Choose task</option>
          {pool.tasks.filter((task) => task.eligible).map((task) => <option key={task.id} value={task.id}>{task.name}</option>)}</select></label>
          : <label>Team<select name="teamId" required defaultValue=""><option value="">Choose team</option>
            {teams.filter((team) => team.assignable).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>}
        <div className="directory-dialog-actions"><button type="button" className="button-outline" onClick={() => setAssignment(null)}>Cancel</button>
          <button className="button-primary" disabled={pending}>Save</button></div>
      </form>}
    </TeamDialog>
  </section>;
}

function CleaningTaskForm({ task, defaultApplause, defaultCooldown, pending, error, canApplause, canCredits, close, save }: {
  task: Definition | null; defaultApplause: number; defaultCooldown: number; pending: boolean; error: string;
  canApplause: boolean; canCredits: boolean; close: () => void; save: (value: Record<string, unknown>) => void;
}) {
  const [steps, setSteps] = useState(task?.steps ?? []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save({ operation: "save", taskId: task?.id ?? null, name: String(form.get("name")),
      instructions: String(form.get("instructions")), area: String(form.get("area")), minutes: Number(form.get("minutes")),
      requiresPhoto: form.has("photo"), approval: form.has("approval"), active: form.has("active"),
      applause: canApplause ? Number(form.get("applause")) : task?.applause ?? 0,
      credits: canCredits ? Number(form.get("credits")) : task?.credits ?? 0,
      cooldown: Number(form.get("cooldown")), steps });
  }
  return <form className="assigned-form" onSubmit={submit}>
    {error && <p className="assigned-error" role="alert">{error}</p>}
    <label>Task name<input name="name" required maxLength={100} defaultValue={task?.name ?? ""} /></label>
    <label>Instructions<textarea name="instructions" maxLength={10000} defaultValue={task?.instructions ?? ""} /></label>
    <div className="assigned-form-grid">
      <label>Cleaning area<input name="area" required maxLength={100} list="cleaning-areas" defaultValue={task?.area ?? ""} /></label>
      <datalist id="cleaning-areas">{["Kitchen", "Lobby", "Drive-Thru", "Restrooms", "Storage", "Exterior"].map((item) => <option key={item} value={item} />)}</datalist>
      <label>Estimated minutes<input name="minutes" type="number" min={1} max={1440} required defaultValue={task?.minutes ?? 15} /></label>
      {canApplause && <label>Applause Points<input name="applause" type="number" min={0} max={100000} required defaultValue={task?.applause ?? defaultApplause} /></label>}
      {canCredits && <label>Crew Credits<input name="credits" type="number" min={0} max={100000} required defaultValue={task?.credits ?? 0} /></label>}
      <label>Cooldown (business days)<input name="cooldown" type="number" min={0} max={3650} required defaultValue={task?.cooldown ?? defaultCooldown} /></label>
    </div>
    <label><span><input name="photo" type="checkbox" defaultChecked={task?.requiresPhoto ?? false} /> Require task photo</span></label>
    <label><span><input name="approval" type="checkbox" defaultChecked={task?.approval ?? true} /> Require manager approval</span></label>
    <label><span><input name="active" type="checkbox" defaultChecked={task?.active ?? true} /> Active</span></label>
    <TaskChecklistEditor steps={steps} onChange={setSteps} />
    <div className="directory-dialog-actions"><button className="button-outline" type="button" onClick={close}>Cancel</button>
      <button className="button-primary" disabled={pending}>Save task</button></div>
  </form>;
}

function CleaningSettingsForm({ settings, pending, error, canApplause, close, save }: {
  settings: Pool["settings"]; pending: boolean; error: string; canApplause: boolean;
  close: () => void; save: (value: Record<string, unknown>) => void;
}) {
  return <form className="assigned-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save({ operation: "settings", enabled: form.has("enabled"), tasksPerTeam: Number(form.get("count")),
      availableTime: String(form.get("open")) || null, deadlineTime: String(form.get("deadline")) || null,
      defaultApplause: canApplause ? Number(form.get("applause")) : settings?.defaultApplause ?? 0,
      defaultCooldown: Number(form.get("cooldown")) });
  }}>
    {error && <p className="assigned-error" role="alert">{error}</p>}
    <label><span><input name="enabled" type="checkbox" defaultChecked={settings?.enabled ?? false} /> Enable automatic daily assignments</span></label>
    <label>Tasks per team<input name="count" type="number" min={0} max={100} required defaultValue={settings?.tasksPerTeam ?? 3} /></label>
    <label>Availability time (empty for business start)<input name="open" type="time" defaultValue={settings?.availableTime?.slice(0, 5) ?? ""} /></label>
    <label>Deadline time (empty for business end)<input name="deadline" type="time" defaultValue={settings?.deadlineTime?.slice(0, 5) ?? ""} /></label>
    {canApplause && <label>Default Applause Points<input name="applause" type="number" min={0} max={100000} required defaultValue={settings?.defaultApplause ?? 0} /></label>}
    <label>Default cooldown (business days)<input name="cooldown" type="number" min={0} max={3650} required defaultValue={settings?.defaultCooldown ?? 0} /></label>
    <div className="directory-dialog-actions"><button className="button-outline" type="button" onClick={close}>Cancel</button>
      <button className="button-primary" disabled={pending}>Save settings</button></div>
  </form>;
}
