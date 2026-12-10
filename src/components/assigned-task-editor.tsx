"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Store, UserRound, UsersRound, Users } from "lucide-react";
import { assignedTaskWindow } from "@/app/actions/assigned-tasks";
import { usePermissions } from "@/components/permission-context";
import { TaskChecklistEditor, type ChecklistStep } from "@/components/task-checklist-editor";
import { TeamDialog } from "@/components/team-dialog";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";

type Task = AssignedTaskWorkspace["assignments"][number];
type Payload = Record<string, unknown>;

export function AssignedTaskEditor({ data, task, pending, submit, close }: {
  data: AssignedTaskWorkspace; task: Task | null; pending: boolean;
  submit: (value: Payload) => void; close: () => void;
}) {
  const [name, setName] = useState(task?.name ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState(task?.priority ?? 1);
  const [businessDate, setBusinessDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [startMode, setStartMode] = useState<"business" | "specific" | "immediate">("business");
  const [openTime, setOpenTime] = useState("");
  const [endMode, setEndMode] = useState<"business" | "specific">("business");
  const [endTime, setEndTime] = useState("");
  const [frequency, setFrequency] = useState<"once" | "day" | "week" | "month" | "custom">("once");
  const [interval, setInterval] = useState(1);
  const [intervalUnit, setIntervalUnit] = useState<"hour" | "day" | "week" | "month">("day");
  const [allowance, setAllowance] = useState(30);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [recurrenceEnd, setRecurrenceEnd] = useState("");
  const [preview, setPreview] = useState<{ key: string; dueAt?: string; availableAt?: string; error?: string } | null>(null);
  const [people, setPeople] = useState<number[]>([]);
  const [teams, setTeams] = useState<number[]>([]);
  const [storeWide, setStoreWide] = useState(false);
  const [sharedStore, setSharedStore] = useState(false);
  const [excludedRoles, setExcludedRoles] = useState<number[]>([]);
  const [picker, setPicker] = useState<"people" | "teams" | null>(null);
  const [search, setSearch] = useState("");
  const [step, setStep] = useState(1);
  const [teamMode, setTeamMode] = useState<0 | 1>(0);
  const [approval, setApproval] = useState(true);
  const [photo, setPhoto] = useState(false);
  const [applause, setApplause] = useState(0);
  const [credits, setCredits] = useState(0);
  const [steps, setSteps] = useState<ChecklistStep[]>([]);
  const [error, setError] = useState("");
  const { displayPermissions } = usePermissions();
  const change = (values: number[], value: number) => values.includes(value)
    ? values.filter((item) => item !== value) : [...values, value];
  const query = search.trim().toLowerCase();
  const selectedPeople = data.people.filter((person) => people.includes(person.id));
  const selectedTeams = data.teams.filter((team) => teams.includes(team.id));
  const scheduleKey = `${businessDate}|${dueDate}|${startMode}|${openTime}|${endMode}|${endTime}`;
  const repeatUnit = frequency === "custom" ? intervalUnit : frequency === "once" ? null : frequency;
  const repeatInterval = frequency === "custom" ? interval : 1;
  const firstWeekday = businessDate ? new Date(`${businessDate}T12:00:00Z`).getUTCDay() : null;
  useEffect(() => {
    if (task || step !== 2 || !businessDate || !dueDate ||
      (startMode === "specific" && !openTime) || (endMode === "specific" && !endTime)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void assignedTaskWindow({ businessDate, dueDate, startMode, openTime: startMode === "specific" ? openTime : null,
        endMode, endTime: endMode === "specific" ? endTime : null })
        .then((result) => { if (active) setPreview({ key: scheduleKey, ...result }); })
        .catch((failure) => {
          console.error("Task schedule preview failed:", failure);
          if (active) setPreview({ key: scheduleKey, error: "Unable to calculate the task schedule. Try again." });
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [businessDate, dueDate, startMode, openTime, endMode, endTime, scheduleKey, step, task]);
  function next() {
    setError("");
    if (step === 1 && (!name.trim() || (!storeWide && !sharedStore && !people.length && !teams.length))) {
      setError(!name.trim() ? "Enter a task name." : "Choose at least one employee or team.");
      return;
    }
    if (step === 2 && (preview?.key !== scheduleKey || !preview.dueAt || preview.error)) {
      setError(preview?.key === scheduleKey && preview.error ? preview.error : "Choose a business date and wait for its deadline preview.");
      return;
    }
    if (step === 2 && repeatUnit && (!data.recurrenceReady || !Number.isInteger(repeatInterval) || repeatInterval < 1 || repeatInterval > 365 ||
      (recurrenceEnd && recurrenceEnd < businessDate) ||
      (repeatUnit === "hour" && (!Number.isInteger(allowance) || allowance < 1 || allowance > interval * 60 ||
        businessDate !== dueDate || !preview?.availableAt || !preview.dueAt ||
        new Date(preview.availableAt).getTime() + allowance * 60000 > new Date(preview.dueAt).getTime() ||
        new Date(preview.availableAt).getTime() + allowance * 60000 <= Date.now())) ||
      (repeatUnit === "week" && (firstWeekday === null || !weekdays.includes(firstWeekday))))) {
      setError(!data.recurrenceReady ? "Install and start the recurring task scheduler before creating a repeating task."
        : "Check the interval, dates and time allowance; weekly repeats must include the first business date.");
      return;
    }
    setStep((current) => Math.min(current + 1, 3));
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (task) {
      if (!name.trim()) { setError("Enter a task name."); return; }
      submit({ operation: "edit", instanceId: task.instanceId, name, description, priority });
      return;
    }
    if (step < 3) { next(); return; }
    if (!name.trim() || (!storeWide && !sharedStore && !people.length && !teams.length)) {
      setStep(1); setError("Enter a task name and choose at least one employee or team."); return;
    }
    if (preview?.key !== scheduleKey || !preview.dueAt || new Date(preview.dueAt).getTime() <= Date.now()) {
      setStep(2); setError("Choose a future business date and availability."); return;
    }
    submit({ operation: "create", name, description, priority, businessDate, dueDate, startMode,
      openTime: startMode === "specific" ? openTime : null, endMode, endTime: endMode === "specific" ? endTime : null,
      people, teams, storeWide, sharedStore, excludedRoles,
      recurrence: repeatUnit ? { unit: repeatUnit, interval: repeatInterval,
        weekdays: repeatUnit === "week" ? weekdays : [], until: recurrenceEnd || null,
        allowance: repeatUnit === "hour" ? allowance : null } : null,
      teamMode, approvalRequired: approval, requiresPhoto: photo, applause, credits, steps });
  }
  function openPicker(value: "people" | "teams") {
    setStoreWide(false);
    setSharedStore(false);
    setExcludedRoles([]);
    setSearch("");
    setPicker(value);
  }
  return <>
    <form className="assigned-form" onSubmit={save} noValidate>
      {!task && <div className="assigned-wizard-steps" aria-label="Task creation steps">
        {["Details and audience", "Schedule", "Completion and rewards"].map((label, index) =>
          <span key={label} aria-current={step === index + 1 ? "step" : undefined}>
            <b>{index + 1}</b>{label}</span>)}
      </div>}
      {error && <p className="assigned-error" role="alert">{error}</p>}
      {(task || step === 1) && <>
        <label>Task name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} /></label>
        <label>Instructions<textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={10000} /></label>
        {!task && <>
          <strong>Audience</strong>
          <div className="assigned-audiences">
            <button type="button" className="assigned-option" onClick={() => openPicker("people")}>
              <UserRound size={20} aria-hidden="true" /> Specific employees<small>{people.length ? `${people.length} selected` : "Choose employees"}</small></button>
            <button type="button" className="assigned-option" onClick={() => openPicker("teams")}>
              <UsersRound size={20} aria-hidden="true" /> Specific teams<small>{teams.length ? `${teams.length} selected` : "Choose teams"}</small></button>
            {data.permissions.includes("tasks.assign_store") && displayPermissions.includes("tasks.assign_store") &&
              <>
                <button type="button" className="assigned-option" aria-pressed={storeWide} onClick={() => {
                  setStoreWide(true); setSharedStore(false); setPeople([]); setTeams([]);
                }}><Users size={20} aria-hidden="true" /> Every employee<small>Each active employee completes their own task.</small></button>
                <button type="button" className="assigned-option" aria-pressed={sharedStore} onClick={() => {
                  setSharedStore(true); setStoreWide(false); setPeople([]); setTeams([]);
                }}><Store size={20} aria-hidden="true" /> Anyone in the store<small>One shared task; any eligible employee can complete it.</small></button>
              </>}
          </div>
          {(storeWide || sharedStore) && <div className="assigned-checklist-builder">
            <strong>Exclude roles (optional)</strong>
            {!data.roleExclusionsInstalled ? <p className="assigned-notice">Install the task role exclusions migration to exclude roles.</p>
              : <div className="assigned-options">{data.roles.map((role) => <button key={role.id} type="button"
                className="assigned-option" aria-pressed={excludedRoles.includes(role.id)}
                onClick={() => setExcludedRoles(change(excludedRoles, role.id))}>
                {role.name}<small>{excludedRoles.includes(role.id) ? "Excluded" : "Eligible"}</small>
              </button>)}</div>}
            <p className="assigned-notice">Exclusions follow each employee&apos;s current store role.</p>
          </div>}
          {(people.length > 0 || teams.length > 0) && <div className="assigned-selection" aria-label="Selected assignees">
            {selectedPeople.map((person) => <button type="button" key={`person-${person.id}`}
              onClick={() => setPeople(change(people, person.id))} aria-label={`Remove ${person.name}`}>
              {person.name} <span aria-hidden="true">×</span></button>)}
            {selectedTeams.map((team) => <button type="button" key={`team-${team.id}`}
              onClick={() => setTeams(change(teams, team.id))} aria-label={`Remove ${team.name}`}>
              {team.name} <span aria-hidden="true">×</span></button>)}
          </div>}
          {teams.length > 0 && <><strong>Team completion</strong><div className="assigned-options">
            <button type="button" className="assigned-option" aria-pressed={teamMode === 0} onClick={() => setTeamMode(0)}>
              Individual<small>Every eligible team member receives their own task.</small></button>
            <button type="button" className="assigned-option" aria-pressed={teamMode === 1} onClick={() => setTeamMode(1)}>
              Collective<small>One eligible team member completes it for the team and receives the reward.</small></button>
          </div></>}
        </>}
      </>}
      {!task && step === 2 && <>
        <strong>Recurrence</strong>
        <div className="assigned-form-grid">
          <label>Repeat<select value={frequency} onChange={(event) => {
            const value = event.target.value;
            if (value === "once" || value === "day" || value === "week" || value === "month" || value === "custom") {
              setFrequency(value);
              if (value !== "once" && startMode === "immediate") setStartMode("business");
              if (value === "week" && firstWeekday !== null && weekdays.length === 0) setWeekdays([firstWeekday]);
            }
          }}><option value="once">One time</option><option value="day">Every day</option>
            <option value="week">Every week</option><option value="month">Every month</option>
            <option value="custom">Custom interval</option></select></label>
          {frequency === "custom" && <><label>Repeat every<input type="number" min={1} max={365} value={interval}
            onChange={(event) => setInterval(Number(event.target.value))} /></label>
            <label>Interval unit<select value={intervalUnit} onChange={(event) => {
              const value = event.target.value;
              if (value === "hour" || value === "day" || value === "week" || value === "month") {
                setIntervalUnit(value);
                if (value === "hour") setDueDate(businessDate);
                if (value === "week" && firstWeekday !== null && weekdays.length === 0) setWeekdays([firstWeekday]);
              }
            }}><option value="hour">Hours</option><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option></select></label></>}
        </div>
        {repeatUnit === "hour" && <label>Minutes allowed per occurrence<input type="number" min={1} max={interval * 60}
          value={allowance} onChange={(event) => setAllowance(Number(event.target.value))} /></label>}
        {repeatUnit === "week" && <div className="assigned-options" aria-label="Repeat on weekdays">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, value) =>
            <button type="button" className="assigned-option" key={day} aria-pressed={weekdays.includes(value)}
              onClick={() => setWeekdays(change(weekdays, value))}>{day}</button>)}
        </div>}
        {repeatUnit === "month" && <p className="assigned-notice">Repeats on the first business date&apos;s day of the month, or the last day in shorter months.</p>}
        {repeatUnit && !data.recurrenceReady && <p className="assigned-error">Recurring tasks require the database migration and an active scheduler.</p>}
        <strong>Schedule dates</strong>
        <div className="assigned-form-grid">
          <label>Start business date<input type="date" value={businessDate} onChange={(event) => {
            const value = event.target.value;
            if (repeatUnit === "hour" || !dueDate || dueDate === businessDate) setDueDate(value);
            if (value && weekdays.length === 0) setWeekdays([new Date(`${value}T12:00:00Z`).getUTCDay()]);
            setBusinessDate(value);
          }} /></label>
          <label>Due business date<input type="date" value={dueDate} min={businessDate} disabled={repeatUnit === "hour"} onChange={(event) => setDueDate(event.target.value)} /></label>
          {repeatUnit && <label>Repeat through (optional)<input type="date" value={recurrenceEnd} min={businessDate}
            onChange={(event) => setRecurrenceEnd(event.target.value)} /></label>}
        </div>
        <strong>Availability window</strong>
        <div className="assigned-form-grid">
          <label>Starts<select value={startMode} onChange={(event) => {
            const value = event.target.value;
            if (value === "business" || value === "specific" || value === "immediate") setStartMode(value);
          }}>
            <option value="business">Start of business day</option><option value="specific">Specific time</option>{!repeatUnit && <option value="immediate">Immediately</option>}
          </select></label>
          <label>Due<select value={endMode} onChange={(event) => {
            const value = event.target.value;
            if (value === "business" || value === "specific") setEndMode(value);
          }}>
            <option value="business">End of business day</option><option value="specific">Specific time</option>
          </select></label>
          {startMode === "specific" && <label>Start time (store time)<input type="time" value={openTime} onChange={(event) => setOpenTime(event.target.value)} /></label>}
          {endMode === "specific" && <label>Due time (store time)<input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></label>}
        </div>
        <p className="assigned-notice">With a scheduled start, a specific due time at or before the start time on the same business date falls on the following calendar day. Times use {data.timezone}.</p>
        {repeatUnit === "hour" && <p className="assigned-notice">The window repeats daily. Each occurrence is due after {allowance} minutes; occurrences that would end after the window closes are not created.</p>}
        {repeatUnit && <p className="assigned-notice">Repeats every {repeatInterval} {repeatUnit}{repeatInterval !== 1 ? "s" : ""}. Both business dates shift together for each occurrence.</p>}
        {businessDate && dueDate && (startMode !== "specific" || openTime) && (endMode !== "specific" || endTime) && <p className={preview?.key === scheduleKey && preview.error ? "assigned-error" : "assigned-notice"} role="status">
          {preview?.key !== scheduleKey ? "Calculating schedule…"
            : preview.error ?? (preview.availableAt && preview.dueAt && `Opens ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: data.timezone }).format(new Date(preview.availableAt))} · Due ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: data.timezone }).format(new Date(preview.dueAt))} (${data.timezone})`)}
        </p>}
      </>}
      {(task || step === 3) && <>
        <label>Priority<select value={priority} onChange={(event) => setPriority(Number(event.target.value))}>
          <option value={0}>Low</option><option value={1}>Normal</option><option value={2}>High</option><option value={3}>Urgent</option>
        </select></label>
        {!task && <>
          <div className="assigned-options">
            <button type="button" className="assigned-option" aria-pressed={approval} onClick={() => setApproval(!approval)}>
              {approval ? "Approval required" : "No approval required"}<small>Toggle manager review.</small></button>
            <button type="button" className="assigned-option" aria-pressed={photo} onClick={() => setPhoto(!photo)}>
              {photo ? "Photo required" : "Photo optional"}<small>Toggle photo evidence.</small></button>
          </div>
          <TaskChecklistEditor steps={steps} onChange={setSteps} installed={data.checklistsInstalled} />
          <div className="assigned-form-grid">
            {data.permissions.includes("points.award_applause") && displayPermissions.includes("points.award_applause") && <label>Applause Points<input type="number" min={0} max={100000} step={1} value={applause}
              onChange={(event) => setApplause(Number(event.target.value))} /></label>}
            {data.permissions.includes("points.award_credits") && displayPermissions.includes("points.award_credits") && <label>Crew Credits<input type="number" min={0} max={100000} step={1} value={credits}
              onChange={(event) => setCredits(Number(event.target.value))} /></label>}
          </div>
          <div className="assigned-wizard-summary"><strong>{name}</strong>
            <span>{sharedStore ? "Anyone in the store · Shared completion" : storeWide ? "Every active employee · Individual completion" : `${people.length} employees · ${teams.length} teams${teams.length ? ` · ${teamMode === 1 ? "Collective" : "Individual"} team completion` : ""}`}</span>
            {preview?.dueAt && <span>Due {new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: data.timezone }).format(new Date(preview.dueAt))} ({data.timezone})</span>}
            {(sharedStore || (teams.length > 0 && teamMode === 1)) && <span>Collective rewards go to the employee who submits the task.</span>}
          </div>
        </>}
      </>}
      <div className="directory-dialog-actions">
        <button type="button" className="button-outline" disabled={pending} onClick={close}>Cancel</button>
        {!task && step > 1 && <button type="button" className="button-outline" disabled={pending} onClick={() => { setError(""); setStep(step - 1); }}>Back</button>}
        <button className="button-primary" disabled={pending}>{pending ? "Saving…" : task ? "Save changes" : step < 3 ? "Continue" : "Create task"}</button>
      </div>
    </form>
    <TeamDialog open={picker !== null} title={picker === "people" ? "Select employees" : "Select teams"} onClose={() => setPicker(null)}>
      <div className="assigned-form">
        <label>Search<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search assignees" /></label>
        {picker === "people" && <div className="assigned-picker" aria-label="Employees">{data.people.filter((person) => person.name.toLowerCase().includes(query)).map((person) =>
          <button key={person.id} type="button" aria-pressed={people.includes(person.id)} onClick={() => setPeople(change(people, person.id))}>
            <span>{person.name}</span><small>{person.role}{people.includes(person.id) ? " · Selected" : ""}</small>
          </button>)}</div>}
        {picker === "teams" && <div className="assigned-picker" aria-label="Teams">{data.teams.filter((team) => team.name.toLowerCase().includes(query)).map((team) =>
          <button key={team.id} type="button" disabled={!team.assignable} aria-pressed={teams.includes(team.id)} onClick={() => setTeams(change(teams, team.id))}>
            <span>{team.name}</span><small>{team.assignable ? `${team.memberCount} active members${teams.includes(team.id) ? " · Selected" : ""}` : "Outside scope; assign eligible employees individually"}</small>
          </button>)}</div>}
        <div className="directory-dialog-actions"><button type="button" className="button-primary" onClick={() => setPicker(null)}>Done</button></div>
      </div>
    </TeamDialog>
  </>;
}
