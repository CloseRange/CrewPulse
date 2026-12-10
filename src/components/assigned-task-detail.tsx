"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { TaskCountdown } from "@/components/task-countdown";
import { RewardDisplay } from "@/components/reward-display";
import { TaskTeam } from "@/components/task-team";
import { ChecklistResponseField } from "@/components/checklist-response-field";
import { inspectionResults, isInspectionIssue } from "@/lib/checklist-inspection";
import { taskActionable, taskOverdue } from "@/lib/assigned-task-notifications";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";

export type AssignedTask = AssignedTaskWorkspace["assignments"][number];
const statuses = ["Locked", "Available", "In Progress", "Awaiting Approval", "Needs Correction", "Completed", "Exempt", "Missed", "Cancelled"];
const priorities = ["Low", "Normal", "High", "Urgent"];

export function taskStatus(status: number) { return statuses[status] ?? "Unknown"; }
export function taskPriority(priority: number) { return priorities[priority] ?? "Unknown"; }
export function taskDate(value: string | null, timezone: string) {
  return value ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(value)) : "No deadline";
}

export function taskHasInspectionIssue(task: AssignedTask) {
  const isIssue = (requirementId: number, response: boolean | string | null) => {
    const requirement = task.checklist.find((step) => step.id === requirementId);
    return requirement?.responseType === "yes_no" && isInspectionIssue({
      answer: typeof response === "boolean" ? response : null, expectedAnswer: requirement.expectedAnswer });
  };
  return task.checklist.some((step) => isIssue(step.id, step.response)) ||
    task.history.some((entry) => entry.checklist.some((step) => isIssue(step.requirementId, step.response)));
}

export function AssignedTaskHistory({ task, timezone, issuesOnly = false }: { task: AssignedTask; timezone: string; issuesOnly?: boolean }) {
  if (!task.history.length) return <p className="assigned-notice">No submission history.</p>;
  return <div className="assigned-history">{task.history.map((entry) => <article className="assigned-history-item" key={entry.id}>
    <strong>{entry.submitterName}</strong> · {taskDate(entry.createdAt, timezone)} · {["Awaiting approval", "Approved", "Needs correction", "Withdrawn"][entry.status] ?? "Unknown"}
    {entry.notes && <p>{entry.notes}</p>}
    {entry.feedback && <p><strong>Feedback:</strong> {entry.feedback}</p>}
    {entry.checklist.length > 0 && <details open={issuesOnly}><summary>Submitted checklist responses</summary>
      {entry.checklist.map((answer) => {
        const step = task.checklist.find((item) => item.id === answer.requirementId);
        const issue = step?.responseType === "yes_no" && isInspectionIssue({
          answer: typeof answer.response === "boolean" ? answer.response : null, expectedAnswer: step.expectedAnswer });
        if (issuesOnly && !issue) return null;
        return <div className="assigned-checklist-row" key={answer.requirementId}><span><strong>{step?.name ?? "Checklist step"}</strong>
          {step?.responseType === "yes_no" && <small>Answer: {answer.response === true ? "Yes" : "No"} {issue && <b className="inspection-issue">Inspection issue</b>}</small>}
          {step?.responseType === "text" && <small>{answer.response}</small>}
          {answer.explanation && <small>Explanation: {answer.explanation}</small>}
          <small>{answer.completedBy} · {taskDate(answer.completedAt, timezone)}</small>
          {answer.hasPhoto && <a href={`/api/assigned-tasks/checklist-evidence/${task.id}/${answer.requirementId}?submissionId=${entry.id}`}
            target="_blank" rel="noreferrer">View step photo</a>}</span></div>;
      })}
    </details>}
    {Array.from({ length: entry.photoCount }, (_, index) => <a key={index}
      href={`/api/assigned-tasks/evidence/${entry.id}/${index}`} target="_blank" rel="noreferrer">
      <Image className="assigned-photo" width={160} height={120} unoptimized
        src={`/api/assigned-tasks/evidence/${entry.id}/${index}`} alt={`Evidence ${index + 1} submitted by ${entry.submitterName}`} />
    </a>)}
  </article>)}</div>;
}

export function AssignedTaskDetail({ task, timezone, canSubmit, pending, action, completed }: {
  task: AssignedTask; timezone: string; canSubmit: boolean; pending: boolean;
  action: (value: Record<string, unknown>) => Promise<boolean>; completed: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const router = useRouter();
  const completedSteps = task.checklist.filter((step) => step.completedAt !== null).length;
  useEffect(() => {
    if (!task.isMine || (!task.teamId && !task.isSharedStore) || task.checklist.length === 0 || ![1, 2, 4].includes(task.status)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [router, task.isMine, task.teamId, task.isSharedStore, task.checklist.length, task.status]);
  async function updateStep(step: AssignedTask["checklist"][number], response: boolean | string | null, explanation: string, evidence: File | null) {
    setError("");
    if (evidence && evidence.size > 5 * 1024 * 1024) { setError("The photo must be 5 MB or smaller."); return false; }
    const form = new FormData();
    form.set("assignmentId", String(task.id));
    form.set("requirementId", String(step.id));
    form.set("response", JSON.stringify(response));
    form.set("explanation", explanation);
    form.set("notes", "");
    if (evidence) form.set("photo", evidence);
    setUploading(true);
    try {
      const response = await fetch("/api/assigned-tasks/submit", { method: "POST", body: form });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error : "The checklist change failed.");
        return false;
      }
      router.refresh();
      return true;
    } catch (failure) {
      console.error("Checklist update failed:", failure);
      setError("Unable to confirm the checklist change. Refresh the task before retrying.");
      return false;
    } finally { setUploading(false); }
  }
  const inspection = inspectionResults(task.checklist.filter((step) => step.responseType === "yes_no").map((step) => ({
    expectedAnswer: step.expectedAnswer, answer: typeof step.response === "boolean" ? step.response : null,
  })));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (task.requiresPhoto && !photo) { setError("A photo is required."); return; }
    if (completedSteps !== task.checklist.length) { setError("Complete every checklist step before submitting."); return; }
    if (photo && photo.size > 5 * 1024 * 1024) { setError("The photo must be 5 MB or smaller."); return; }
    const form = new FormData();
    form.set("assignmentId", String(task.id));
    form.set("notes", notes);
    if (photo) form.set("photo", photo);
    setUploading(true);
    try {
      const response = await fetch("/api/assigned-tasks/submit", { method: "POST", body: form });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error : "The task submission failed.");
        return;
      }
      completed();
    } catch (failure) {
      console.error("Task submission failed:", failure);
      setError("Unable to confirm the submission. Refresh the task before retrying.");
    } finally { setUploading(false); }
  }
  return <div className="assigned-detail">
    <div><span className={`assigned-status${taskOverdue(task) ? " overdue" : ""}`}>{taskOverdue(task) ? "Overdue · " : ""}{taskStatus(task.status)}</span>
      {!task.isOptional && <span className="assigned-priority">{taskPriority(task.priority)}</span>}</div>
    {task.isOptional && task.teamId && <TaskTeam name={task.assigneeName} icon={task.teamIcon} color={task.teamColor} />}
    <RewardDisplay applause={task.applausePoints} credits={task.crewCredits} />
    {task.isOptional && (task.applausePoints > 0 || task.crewCredits > 0) && <small className="assigned-notice">The reward goes to the employee who successfully submits this collective task.</small>}
    {!task.isOptional && (task.teamId || task.isSharedStore) && (task.applausePoints > 0 || task.crewCredits > 0) &&
      <small className="assigned-notice">Reward awarded to the submitter.</small>}
    {taskActionable(task) && task.dueAt && <div><TaskCountdown target={task.dueAt} timezone={timezone} /></div>}
    {task.isOptional && <strong>Instructions</strong>}
    <p>{task.description || "No instructions provided."}</p>
    <p>{task.isOptional ? `Due ${taskDate(task.dueAt, timezone)}` : `Assigned by ${task.assignedBy} · Due ${taskDate(task.dueAt, timezone)} · Assigned task`}</p>
    <p>{task.approvalRequired ? "Manager approval required" : "No approval required"} · {task.requiresPhoto ? "Photo required" : "Photo optional"}</p>
    {task.checklist.length > 0 && <section className="assigned-checklist-builder">
      <strong>Checklist · {completedSteps} of {task.checklist.length} completed</strong>
      <progress value={completedSteps} max={task.checklist.length} />
      {task.checklist.some((step) => step.responseType === "yes_no" && step.expectedAnswer !== null) &&
        <><p className="inspection-summary">{inspection.answered} questions answered · {inspection.passed} passed · {inspection.issues} issues
          {inspection.score !== null && ` · ${inspection.score}% inspection score`}</p>
          <label><span><input type="checkbox" checked={issuesOnly} onChange={(event) => setIssuesOnly(event.target.checked)} /> Show issues only</span></label></>}
      {task.checklist.filter((step) => !issuesOnly || (step.responseType === "yes_no" &&
        isInspectionIssue({ answer: typeof step.response === "boolean" ? step.response : null, expectedAnswer: step.expectedAnswer }))).map((step) => <div className="assigned-checklist-row" key={step.id}>
        <span><strong>{step.name}</strong>{step.instructions && <small>{step.instructions}</small>}
          {step.answeredAt && <small>{step.completedAt ? "Completed" : "Answered"} by {step.completedBy} · {taskDate(step.answeredAt, timezone)}</small>}
          {step.answeredAt && step.responseType === "yes_no" && <small>Answer: {step.response === true ? "Yes" : "No"}
            {isInspectionIssue({ answer: typeof step.response === "boolean" ? step.response : null, expectedAnswer: step.expectedAnswer }) &&
              <span className="inspection-issue"> Inspection issue</span>}</small>}
          {step.answeredAt && step.responseType === "text" && <small>{step.response}</small>}
          {step.explanation && <small>Explanation: {step.explanation}</small>}
          {step.hasPhoto && <a href={`/api/assigned-tasks/checklist-evidence/${task.id}/${step.id}`} target="_blank" rel="noreferrer">View step photo</a>}</span>
        {task.isMine && canSubmit && taskActionable(task) && <ChecklistResponseField key={`${step.id}:${step.answeredAt ?? ""}`} step={step}
          disabled={pending || uploading} save={updateStep} />}
      </div>)}
    </section>}
    {task.isMine && canSubmit && task.status === 1 && taskActionable(task) && <button className="button-outline" type="button" disabled={pending || uploading}
      onClick={() => void action({ operation: "start", assignmentId: task.id }).then((success) => { if (success) completed(); })}>Start task</button>}
    {task.isMine && canSubmit && taskActionable(task) && <form className="assigned-form" onSubmit={(event) => void submit(event)}>
      {error && <p className="assigned-error" role="alert">{error}</p>}
      <label>Submission notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={10000} /></label>
      <label>{task.requiresPhoto ? "Required photo" : "Photo evidence (optional)"}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} />
      </label>
      <small className="assigned-notice">JPEG, PNG or WebP, up to 5 MB.</small>
      <button className="button-primary" disabled={pending || uploading || completedSteps !== task.checklist.length}>{uploading ? "Submitting…" : "Submit for completion"}</button>
    </form>}
    <section><h3>Submission history</h3><AssignedTaskHistory task={task} timezone={timezone} issuesOnly={issuesOnly} /></section>
    {task.deadlineHistory.length > 0 && <section><h3>Deadline and recovery history</h3>
      <div className="assigned-history">{task.deadlineHistory.map((event) => <article className="assigned-history-item" key={event.id}>
        <strong>{event.event.replaceAll("_", " ")}</strong> · {taskDate(event.createdAt, timezone)} · {event.actor}
        {event.previousDueAt && <p>Previous deadline: {taskDate(event.previousDueAt, timezone)}</p>}
        {event.dueAt && event.dueAt !== event.previousDueAt && <p>Deadline: {taskDate(event.dueAt, timezone)}</p>}
        {event.reason && <p>{event.reason}</p>}
      </article>)}</div></section>}
  </div>;
}
