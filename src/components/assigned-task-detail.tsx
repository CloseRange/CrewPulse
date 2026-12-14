"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { TaskCountdown } from "@/components/task-countdown";
import { RewardDisplay } from "@/components/reward-display";
import { TaskTeam } from "@/components/task-team";
import { ChecklistResponseField } from "@/components/checklist-response-field";
import { TaskPhotoInput } from "@/components/task-photo-input";
import { inspectionResults, isInspectionIssue } from "@/lib/checklist-inspection";
import { dashboardHasInspectionIssue } from "@/lib/dashboard-summary";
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
  return dashboardHasInspectionIssue(task);
}

function postTaskForm(form: FormData, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/assigned-tasks/submit");
    request.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)); };
    request.onerror = () => reject(new Error("network"));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) { resolve(); return; }
      try {
        const result: unknown = JSON.parse(request.responseText);
        reject(new Error(typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error : "The task submission failed."));
      } catch { reject(new Error("The task submission failed.")); }
    };
    request.send(form);
  });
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

export function AssignedTaskDetail({ task, timezone, canSubmit, pending, completed }: {
  task: AssignedTask; timezone: string; canSubmit: boolean; pending: boolean;
  completed: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [editing, setEditing] = useState<number[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(task.requiresPhoto);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const formId = useId();
  const submitting = useRef(false);
  const router = useRouter();
  const completedSteps = task.checklist.filter((step) => step.completedAt !== null).length;
  const remaining = task.checklist.length - completedSteps;
  const actionable = task.isMine && canSubmit && taskActionable(task);
  const feedback = task.status === 4 ? [...task.history].reverse().find((entry) => entry.feedback)?.feedback : null;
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
      await postTaskForm(form, setUploadProgress);
      router.refresh();
      return true;
    } catch (failure) {
      console.error("Checklist update failed:", failure);
      setError(failure instanceof Error && failure.message !== "network" ? failure.message
        : "Unable to confirm the checklist change. Refresh the task before retrying.");
      return false;
    } finally { setUploading(false); setUploadProgress(null); }
  }
  const inspection = inspectionResults(task.checklist.filter((step) => step.responseType === "yes_no").map((step) => ({
    expectedAnswer: step.expectedAnswer, answer: typeof step.response === "boolean" ? step.response : null,
  })));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    if (task.requiresPhoto && !photo) { setError("A photo is required."); return; }
    if (completedSteps !== task.checklist.length || editing.length) { setError("Complete every checklist step before submitting."); return; }
    if (photo && photo.size > 5 * 1024 * 1024) { setError("The photo must be 5 MB or smaller."); return; }
    const form = new FormData();
    form.set("assignmentId", String(task.id));
    form.set("notes", notes);
    if (photo) form.set("photo", photo);
    submitting.current = true;
    setUploading(true);
    try {
      await postTaskForm(form, setUploadProgress);
      completed();
    } catch (failure) {
      console.error("Task submission failed:", failure);
      setError(failure instanceof Error && failure.message !== "network" ? failure.message : "Unable to confirm the submission. Refresh the task before retrying.");
    } finally { submitting.current = false; setUploading(false); setUploadProgress(null); }
  }
  return <div className="assigned-detail">
    {task.status !== 1 && <div><span className={`assigned-status${taskOverdue(task) ? " overdue" : ""}`}>{taskOverdue(task) ? "Overdue · " : ""}{taskStatus(task.status)}</span>
      {task.priority >= 2 && <span className="assigned-priority">{taskPriority(task.priority)}</span>}</div>}
    {task.teamId && <TaskTeam name={task.assigneeName} icon={task.teamIcon} color={task.teamColor} />}
    {task.isSharedStore && <small className="assigned-notice">Shared store task</small>}
    <RewardDisplay applause={task.applausePoints} credits={task.crewCredits} />
    {task.isOptional && (task.applausePoints > 0 || task.crewCredits > 0) && <small className="assigned-notice">The reward goes to the employee who successfully submits this collective task.</small>}
    {!task.isOptional && (task.teamId || task.isSharedStore) && (task.applausePoints > 0 || task.crewCredits > 0) &&
      <small className="assigned-notice">Reward awarded to the submitter.</small>}
    {taskActionable(task) && task.dueAt && <div><TaskCountdown target={task.dueAt} timezone={timezone} /></div>}
    {task.approvalRequired && <small className="assigned-notice">Manager approval required</small>}
    {feedback && <div className="task-correction"><strong>Manager feedback</strong><p>{feedback}</p></div>}
    {task.description && <div><strong>Instructions</strong><p>{task.description}</p></div>}
    <details className="task-extra"><summary>Assignment Information</summary>
      <p>Assigned by {task.assignedBy}</p><p>Deadline: {taskDate(task.dueAt, timezone)}</p>
      <p>{task.isOptional ? "Optional cleaning task" : "Assigned task"}{task.priority >= 2 ? ` · ${taskPriority(task.priority)} priority` : ""}</p>
    </details>
    {task.checklist.length > 0 && <section className="assigned-checklist-builder">
      <strong>Checklist · {completedSteps} of {task.checklist.length} completed</strong>
      <progress className={completedSteps === task.checklist.length ? "complete" : ""} value={completedSteps} max={task.checklist.length} aria-label={`${completedSteps} of ${task.checklist.length} requirements completed`} />
      {task.checklist.some((step) => step.responseType === "yes_no" && step.expectedAnswer !== null) &&
        <><p className="inspection-summary">{inspection.answered} questions answered · {inspection.passed} passed · {inspection.issues} issues
          {inspection.score !== null && ` · ${inspection.score}% inspection score`}</p>
          <label><span><input type="checkbox" checked={issuesOnly} onChange={(event) => setIssuesOnly(event.target.checked)} /> Show issues only</span></label></>}
      {task.checklist.filter((step) => !issuesOnly || (step.responseType === "yes_no" &&
        isInspectionIssue({ answer: typeof step.response === "boolean" ? step.response : null, expectedAnswer: step.expectedAnswer }))).map((step) => <div className="assigned-checklist-row" key={step.id}>
        <span>{!(actionable && step.responseType === "checkbox") && <><strong>{step.name}</strong>{step.instructions && <small>{step.instructions}</small>}</>}
          {step.answeredAt && <small>By {step.completedBy}</small>}
          {!actionable && step.answeredAt && step.responseType === "yes_no" && <small>Answer: {step.response === true ? "Yes" : "No"}
            {isInspectionIssue({ answer: typeof step.response === "boolean" ? step.response : null, expectedAnswer: step.expectedAnswer }) &&
              <span className="inspection-issue"> Inspection issue</span>}</small>}
          {!actionable && step.answeredAt && step.responseType === "text" && <small>{step.response}</small>}
          {step.explanation && <small>Explanation: {step.explanation}</small>}
          {step.hasPhoto && <a href={`/api/assigned-tasks/checklist-evidence/${task.id}/${step.id}`} target="_blank" rel="noreferrer">View step photo</a>}</span>
        {actionable && <ChecklistResponseField key={`${step.id}:${step.answeredAt ?? ""}`} step={step}
          disabled={pending || uploading} save={updateStep}
          onEditing={(active) => setEditing((previous) => active ? [...new Set([...previous, step.id])] : previous.filter((id) => id !== step.id))} />}
      </div>)}
    </section>}
    {actionable && <form id={formId} className="assigned-form task-submit-form" onSubmit={(event) => void submit(event)}>
      <div className="task-optional-actions">
        <button type="button" onClick={() => setNotesOpen(!notesOpen)}>{notesOpen ? "Hide Notes" : "Add Notes"}</button>
        {!task.requiresPhoto && <button type="button" onClick={() => setPhotoOpen(!photoOpen)}>{photoOpen ? "Hide Photo" : "Add Photo"}</button>}
      </div>
      {notesOpen && <label>Submission notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={10000} /></label>}
      {photoOpen && <TaskPhotoInput required={task.requiresPhoto} photo={photo} onChange={setPhoto} disabled={pending || uploading} />}
    </form>}
    {task.history.length > 0 && <details className="task-extra"><summary>Submission history</summary><AssignedTaskHistory task={task} timezone={timezone} issuesOnly={issuesOnly} /></details>}
    {task.deadlineHistory.length > 0 && <details className="task-extra"><summary>Deadline and recovery history</summary>
      <div className="assigned-history">{task.deadlineHistory.map((event) => <article className="assigned-history-item" key={event.id}>
        <strong>{event.event.replaceAll("_", " ")}</strong> · {taskDate(event.createdAt, timezone)} · {event.actor}
        {event.previousDueAt && <p>Previous deadline: {taskDate(event.previousDueAt, timezone)}</p>}
        {event.dueAt && event.dueAt !== event.previousDueAt && <p>Deadline: {taskDate(event.dueAt, timezone)}</p>}
        {event.reason && <p>{event.reason}</p>}
      </article>)}</div></details>}
    {actionable && <div className="task-submit-footer">
      {error && <p className="assigned-error" role="alert">{error}</p>}
      {(remaining > 0 || editing.length > 0 || (task.requiresPhoto && !photo)) && <small>{remaining > 0 ? `${remaining} ${remaining === 1 ? "step" : "steps"} remaining`
        : editing.length ? "Save your response to continue" : "1 required photo missing"}</small>}
      <button form={formId} type="submit" className="button-primary" disabled={pending || uploading || remaining > 0 || editing.length > 0 || (task.requiresPhoto && !photo)}>
        {uploading ? `Saving${uploadProgress !== null ? ` · ${uploadProgress}%` : "…"}`
          : task.status === 4 ? "Resubmit Task" : task.approvalRequired ? "Submit for Approval" : "Complete Task"}</button>
    </div>}
  </div>;
}
