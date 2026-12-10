"use client";

import { useEffect, useState, type FormEvent } from "react";
import { assignedScheduleWindow } from "@/app/actions/assigned-tasks";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";

type Schedule = AssignedTaskWorkspace["recurrences"][number];

export function AssignedTaskScheduleEditor({ schedule, timezone, pending, submit }: {
  schedule: Schedule; timezone: string; pending: boolean; submit: (value: Record<string, unknown>) => void;
}) {
  const [businessDate, setBusinessDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [unit, setUnit] = useState(schedule.unit);
  const [interval, setInterval] = useState(schedule.frequency);
  const [weekdays, setWeekdays] = useState(schedule.weekdays);
  const [until, setUntil] = useState(schedule.until_date ?? "");
  const [allowance, setAllowance] = useState(schedule.allowance ?? 30);
  const [startMode, setStartMode] = useState(schedule.start_mode);
  const [openTime, setOpenTime] = useState(schedule.open_time?.slice(0, 5) ?? "");
  const [endMode, setEndMode] = useState(schedule.end_mode);
  const [endTime, setEndTime] = useState(schedule.end_time?.slice(0, 5) ?? "");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ key: string; availableAt?: string; dueAt?: string; error?: string } | null>(null);
  const key = `${businessDate}|${dueDate}|${startMode}|${openTime}|${endMode}|${endTime}`;
  useEffect(() => {
    if (!businessDate || !dueDate || (startMode === "specific" && !openTime) || (endMode === "specific" && !endTime)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void assignedScheduleWindow({ scheduleId: schedule.id, businessDate, dueDate, startMode,
        openTime: startMode === "specific" ? openTime : null, endMode, endTime: endMode === "specific" ? endTime : null })
        .then((result) => { if (active) setPreview({ key, ...result }); })
        .catch((failure) => {
          console.error("Recurring schedule preview failed:", failure);
          if (active) setPreview({ key, error: "Unable to preview this schedule." });
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [businessDate, dueDate, startMode, openTime, endMode, endTime, key, schedule.id]);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const weekday = businessDate ? new Date(`${businessDate}T12:00:00Z`).getUTCDay() : null;
    if (preview?.key !== key || !preview.availableAt || !preview.dueAt || preview.error ||
      !Number.isInteger(interval) || interval < 1 || interval > 365 || (until && until < businessDate) ||
      (unit === "week" && (weekday === null || !weekdays.includes(weekday))) ||
      (unit === "hour" && (!Number.isInteger(allowance) || allowance < 1 || allowance > interval * 60 ||
        businessDate !== dueDate || new Date(preview.availableAt).getTime() + allowance * 60000 > new Date(preview.dueAt).getTime()))) {
      setError("Choose valid future dates, an interval, and a time allowance that fits the window. Weekly repeats must include the first date.");
      return;
    }
    setError("");
    submit({ operation: "edit_schedule", scheduleId: schedule.id, businessDate, dueDate, startMode,
      openTime: startMode === "specific" ? openTime : null, endMode, endTime: endMode === "specific" ? endTime : null,
      recurrence: { unit, interval, weekdays: unit === "week" ? weekdays : [], until: until || null,
        allowance: unit === "hour" ? allowance : null } });
  }
  const format = (value: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(value));
  return <form className="assigned-form" onSubmit={save} noValidate>
    <p className="assigned-notice">Changes apply to future occurrences. Current and historical work is preserved.</p>
    {error && <p className="assigned-error" role="alert">{error}</p>}
    <strong>Recurrence</strong>
    <div className="assigned-form-grid">
      <label>Repeat every<input type="number" min={1} max={365} value={interval} onChange={(event) => setInterval(Number(event.target.value))} /></label>
      <label>Interval<select value={unit} onChange={(event) => {
        const value = event.target.value;
        if (value === "hour" || value === "day" || value === "week" || value === "month") {
          setUnit(value);
          if (value === "hour") setDueDate(businessDate);
          if (value === "week" && !weekdays.length && businessDate) setWeekdays([new Date(`${businessDate}T12:00:00Z`).getUTCDay()]);
        }
      }}><option value="hour">Hours</option><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option></select></label>
      {unit === "hour" && <label>Minutes allowed per occurrence<input type="number" min={1} max={interval * 60} value={allowance}
        onChange={(event) => setAllowance(Number(event.target.value))} /></label>}
    </div>
    {unit === "week" && <div className="assigned-options" aria-label="Repeat on weekdays">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, value) =>
        <button type="button" className="assigned-option" key={day} aria-pressed={weekdays.includes(value)}
          onClick={() => setWeekdays(weekdays.includes(value) ? weekdays.filter((item) => item !== value) : [...weekdays, value])}>{day}</button>)}
    </div>}
    {unit === "month" && <p className="assigned-notice">Shorter months use their last day when needed.</p>}
    <strong>Schedule dates</strong>
    <div className="assigned-form-grid">
      <label>First future business date<input type="date" value={businessDate} onChange={(event) => {
        const value = event.target.value;
        if (unit === "hour" || !dueDate || dueDate === businessDate) setDueDate(value);
        if (value && !weekdays.length) setWeekdays([new Date(`${value}T12:00:00Z`).getUTCDay()]);
        setBusinessDate(value);
      }} /></label>
      <label>First due business date<input type="date" min={businessDate} value={dueDate} disabled={unit === "hour"} onChange={(event) => setDueDate(event.target.value)} /></label>
      <label>Repeat through (optional)<input type="date" min={businessDate} value={until} onChange={(event) => setUntil(event.target.value)} /></label>
    </div>
    <strong>Availability window</strong>
    <div className="assigned-form-grid">
      <label>Starts<select value={startMode} onChange={(event) => setStartMode(event.target.value === "specific" ? "specific" : "business")}>
        <option value="business">Start of business day</option><option value="specific">Specific time</option></select></label>
      <label>Due<select value={endMode} onChange={(event) => setEndMode(event.target.value === "specific" ? "specific" : "business")}>
        <option value="business">End of business day</option><option value="specific">Specific time</option></select></label>
      {startMode === "specific" && <label>Start time ({timezone})<input type="time" value={openTime} onChange={(event) => setOpenTime(event.target.value)} /></label>}
      {endMode === "specific" && <label>Due time ({timezone})<input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></label>}
    </div>
    {unit === "hour" && <p className="assigned-notice">The window repeats daily; each occurrence is due after {allowance} minutes.</p>}
    {businessDate && dueDate && <p role="status" className={preview?.key === key && preview.error ? "assigned-error" : "assigned-notice"}>
      {preview?.key !== key ? "Calculating schedule…" : preview.error ?? (preview.availableAt && preview.dueAt &&
        `Opens ${format(preview.availableAt)} · Window ends ${format(preview.dueAt)} (${timezone})`)}
    </p>}
    <button className="button-primary" disabled={pending}>Save schedule</button>
  </form>;
}
