"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { assignedTaskAction } from "@/app/actions/assigned-tasks";
import { taskDate } from "@/components/assigned-task-detail";
import { useConfirmation } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { usePermissions } from "@/components/permission-context";
import { TeamDialog } from "@/components/team-dialog";
import { inspectionResults, isInspectionIssue } from "@/lib/checklist-inspection";
import type { AssignedTaskWorkspace } from "@/lib/assigned-tasks";
import "./assigned-tasks.css";

type Task = AssignedTaskWorkspace["assignments"][number];
type Entry = Task["history"][number];

function submittedAgo(value: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const units = [{ name: "day", seconds: 86400 }, { name: "hour", seconds: 3600 }, { name: "minute", seconds: 60 }];
  const unit = units.find((item) => seconds >= item.seconds)!;
  const count = Math.floor(seconds / unit.seconds);
  return `${count} ${unit.name}${count === 1 ? "" : "s"} ago`;
}

export function AssignedTaskApprovals({ data }: { data: AssignedTaskWorkspace }) {
  const router = useRouter();
  const { displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const [selected, setSelected] = useState<{ task: Task; entry: Entry } | null>(null);
  const [preview, setPreview] = useState<{ url: string; label: string } | null>(null);
  const [view, setView] = useState<"pending" | "approved" | "returned">("pending");
  const [feedback, setFeedback] = useState("");
  const [returnedSteps, setReturnedSteps] = useState<number[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const canDisplay = !loading && ["tasks.verify", "tasks.verify_all"].some((key) =>
    data.permissions.some((permission) => permission === key) && displayPermissions.some((permission) => permission === key));
  const items = canDisplay ? data.assignments.flatMap((task) => task.history.filter((entry) =>
    view === "pending" ? entry.canReview : entry.canReviewHistory && entry.reviewedBy !== null &&
      entry.status === (view === "approved" ? 1 : 2)).map((entry) => ({ task, entry })))
    .sort((a, b) => new Date(b.entry.createdAt).getTime() - new Date(a.entry.createdAt).getTime()) : [];
  async function review(entry: Entry, approve: boolean, message: string, returned: number[] = []) {
    setError(""); setPending(true);
    try {
      const result = await assignedTaskAction({ operation: "review", submissionId: entry.id, approve, feedback: message,
        ...(entry.checklist.length ? { returnedStepIds: returned } : {}) });
      if (result.error || !result.success) { setError(result.error ?? "Unable to review the submission."); return; }
      setSelected(null); setFeedback(""); setNotice(approve ? "Task approved." : "Correction requested.");
      router.refresh();
    } catch (failure) {
      console.error("Task review failed:", failure);
      setError("Unable to reach the server. Try again.");
    } finally { setPending(false); }
  }
  return <>
    {confirmationDialog}
    <PageHeading eyebrow="TASK MANAGEMENT" title="Approvals" description="Review work submitted by your team." />
    {notice && <p className="assigned-toast" role="status">{notice}</p>}
    {error && !selected && <p className="assigned-error" role="alert">{error}</p>}
    <div className="assigned-subtabs" aria-label="Approval views">
      {(["pending", "approved", "returned"] as const).map((item) => <button key={item} type="button"
        aria-pressed={view === item} onClick={() => setView(item)}>{{ pending: "Pending", approved: "Approved", returned: "Returned" }[item]}</button>)}
    </div>
    <div className="assigned-list">{items.map(({ task, entry }) => {
      const late = task.dueAt !== null && new Date(entry.createdAt).getTime() > new Date(task.dueAt).getTime();
      const questions = entry.checklist.flatMap((step) => {
        const definition = task.checklist.find((item) => item.id === step.requirementId);
        return definition?.responseType === "yes_no" ? [{
          expectedAnswer: definition.expectedAnswer, answer: typeof step.response === "boolean" ? step.response : null,
        }] : [];
      });
      const inspection = inspectionResults(questions);
      return <article className="assigned-review" key={entry.id}>
        <div className="assigned-review-head"><span className="assigned-avatar">{entry.submitterName.slice(0, 1).toUpperCase()}</span>
          <div className="assigned-task-main"><strong>{entry.submitterName}</strong>
            <span className="assigned-task-meta">{task.name}{task.teamId || task.isSharedStore ? ` · ${task.assigneeName}` : ""}
              {" · "}<span title={taskDate(entry.createdAt, data.timezone)}>{submittedAgo(entry.createdAt, data.generatedAt)}</span>
              {late && <span className="assigned-status overdue">Late</span>}</span></div></div>
        {entry.notes && <p>{entry.notes}</p>}
        {entry.feedback && view === "returned" && <p><strong>Feedback:</strong> {entry.feedback}</p>}
        {Array.from({ length: entry.photoCount }, (_, index) => <button key={index} type="button" className="assigned-photo-button"
          onClick={() => setPreview({ url: `/api/assigned-tasks/evidence/${entry.id}/${index}`, label: entry.submitterName })} aria-label={`Preview evidence ${index + 1} from ${entry.submitterName}`}>
          <Image className="assigned-photo" width={160} height={120} unoptimized
            src={`/api/assigned-tasks/evidence/${entry.id}/${index}`} alt={`Evidence ${index + 1} submitted by ${entry.submitterName}`} />
        </button>)}
        {questions.some((question) => question.expectedAnswer !== null) && <p className="inspection-summary">
          {inspection.answered} questions answered · {inspection.passed} passed · {inspection.issues} issues
          {inspection.score !== null && ` · ${inspection.score}% inspection score`}</p>}
        {entry.checklist.length > 0 && <details open={inspection.issues > 0}><summary>Checklist · {entry.checklist.length} steps</summary>
          {entry.checklist.map((step) => {
            const definition = task.checklist.find((item) => item.id === step.requirementId);
            const issue = definition?.responseType === "yes_no" && isInspectionIssue({
              answer: typeof step.response === "boolean" ? step.response : null, expectedAnswer: definition.expectedAnswer });
            return <div className="assigned-checklist-row" key={step.requirementId}>
            <span><strong>{definition?.name ?? "Checklist step"}</strong>
              {definition?.responseType === "yes_no" && <small>Answer: {step.response === true ? "Yes" : "No"} {issue && <b className="inspection-issue">Inspection issue</b>}</small>}
              {definition?.responseType === "text" && <small>{step.response}</small>}
              {step.explanation && <small>Explanation: {step.explanation}</small>}
              <small>{step.completedBy} · {taskDate(step.completedAt, data.timezone)}</small></span>
            {step.hasPhoto && <button type="button" onClick={() => setPreview({
              url: `/api/assigned-tasks/checklist-evidence/${task.id}/${step.requirementId}?submissionId=${entry.id}`,
              label: step.completedBy,
            })}>View photo</button>}
          </div>; })}
        </details>}
        {view === "pending" && <div className="assigned-card-actions"><button type="button" className="button-primary assigned-approve" disabled={pending} onClick={() => void (async () => {
          if (await confirm({ title: "Approve this task?", description: `Approve ${task.name} submitted by ${entry.submitterName}.`, confirmLabel: "Approve" }))
            await review(entry, true, "");
        })()}>Approve</button>
          <button type="button" className="button-outline" disabled={pending} onClick={() => { setError(""); setFeedback(""); setReturnedSteps([]); setSelected({ task, entry }); }}>Return for correction</button></div>}
      </article>;
    })}</div>
    {!items.length && <p className="assigned-notice">{canDisplay ? view === "pending" ? "No submissions need your review." : "No submissions in this view." : "Approval actions are not available for the displayed role."}</p>}
    <TeamDialog open={preview !== null} title="Photo evidence" wide onClose={() => setPreview(null)}>
      {preview && <Image className="assigned-photo-preview" width={1000} height={800} unoptimized
        src={preview.url} alt={`Evidence from ${preview.label}`} />}
    </TeamDialog>
    <TeamDialog open={selected !== null} title="Request correction" onClose={() => !pending && setSelected(null)}>
      {selected && <form className="assigned-form" onSubmit={(event) => {
        event.preventDefault();
        if (!feedback.trim()) { setError("Provide feedback for the employee."); return; }
        void review(selected.entry, false, feedback, returnedSteps);
      }}>
        <p>{selected.task.name} · {selected.entry.submitterName}</p>
        {error && <p className="assigned-error" role="alert">{error}</p>}
        <label>Feedback<textarea required maxLength={10000} value={feedback} onChange={(event) => setFeedback(event.target.value)} /></label>
        {selected.entry.checklist.length > 0 && <fieldset><legend>Steps to redo (optional)</legend>
          {selected.entry.checklist.map((step) => <label key={step.requirementId}>
            <input type="checkbox" checked={returnedSteps.includes(step.requirementId)} onChange={(event) =>
              setReturnedSteps(event.target.checked ? [...returnedSteps, step.requirementId] : returnedSteps.filter((id) => id !== step.requirementId))} />
            {selected.task.checklist.find((item) => item.id === step.requirementId)?.name ?? "Checklist step"}
          </label>)}
        </fieldset>}
        <div className="directory-dialog-actions"><button className="button-outline" type="button" disabled={pending} onClick={() => setSelected(null)}>Cancel</button>
          <button className="button-primary" disabled={pending}>Request correction</button></div>
      </form>}
    </TeamDialog>
  </>;
}
