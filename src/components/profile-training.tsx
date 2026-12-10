"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { trainingAction } from "@/app/actions/training";
import { TeamDialog } from "@/components/team-dialog";
import type { ProfileTraining } from "@/lib/profile-training";
import "./training-workspace.css";

export function ProfileTrainingView({ data, userId, canManage }: { data: ProfileTraining; userId: number; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState("");
  const [trainerId, setTrainerId] = useState("");
  const [days, setDays] = useState("7");
  const [retrain, setRetrain] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const group = data.choices.find((item) => item.id === Number(groupId));
  const current = data.assignments.filter((item) => !["completed", "exempt", "cancelled"].includes(item.status));
  const history = data.assignments.filter((item) => ["completed", "exempt", "cancelled"].includes(item.status));
  function openAssign() {
    const requested = new URLSearchParams(window.location.search).get("trainingGroup");
    setGroupId(data.choices.some((item) => String(item.id) === requested) ? requested ?? "" : "");
    setTrainerId(""); setMessage(null); setOpen(true);
  }
  function assign() {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await trainingAction({ operation: "group_assign", groupId: Number(groupId),
          userId, trainerId: Number(trainerId), days: Number(days), retrain });
        if (result.error || !result.success) { setMessage({ text: result.error ?? "Unable to assign training.", error: true }); return; }
        setOpen(false); setMessage({ text: "Training group assigned.", error: false }); router.refresh();
      } catch (error) {
        console.error("Unable to assign training group:", error);
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  return <div className="training-workspace">
    {message && !open && <p className={message.error ? "training-error" : "training-message"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    <section className="employee-profile-card">
      <div className="employee-profile-section-heading"><div><h2>Training groups</h2><p>Requirements are preserved when a group changes.</p></div>
        {canManage && data.installed && <button className="button-primary" type="button" onClick={openAssign}>Assign Training Group</button>}</div>
      {!data.baseInstalled ? <p className="training-error">Training is not installed. Apply the training migration.</p>
        : !data.installed ? <p className="training-error">Training Groups are not installed. Apply the Training Groups migration.</p>
        : data.groups.length ? <div className="training-list">{data.groups.map((group) => <div className="training-card" key={group.id}>
          <strong>{group.name}</strong><p className="training-muted">{group.completed} / {group.total} completed</p>
          <progress value={group.completed} max={group.total || 1} aria-label={`${group.name} progress`} />
        </div>)}</div> : <p className="training-empty">No training groups assigned.</p>}
    </section>
    <section className="employee-profile-card"><h2>Outstanding training</h2>
      {current.length ? <div className="training-list">{current.map((item) => <div className="training-card" key={item.id}>
        <strong>{item.name}</strong><p className="training-muted">{item.status.replaceAll("_", " ")}</p></div>)}</div> : <p className="training-empty">No outstanding training.</p>}
    </section>
    <section className="employee-profile-card"><h2>Training history</h2>
      {history.length ? <div className="training-list">{history.map((item) => <div className="training-card" key={item.id}>
        <strong>{item.name}</strong><p className="training-muted">{item.status}</p></div>)}</div> : <p className="training-empty">No completed training history.</p>}
    </section>
    <TeamDialog open={open && canManage} title="Assign training group" onClose={() => !pending && setOpen(false)} wide>
      <form className="training-form training-dialog" onSubmit={(event) => { event.preventDefault(); assign(); }}>
        {message?.error && <p className="training-error" role="alert">{message.text}</p>}
        <label>Training group<select value={groupId} required onChange={(event) => { setGroupId(event.target.value); setTrainerId(""); }}>
          <option value="">Select a group</option>{data.choices.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        {group && <><div><strong>Included training</strong><ol>{group.trainings.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}</ol></div>
          <label>Qualified trainer<select required value={trainerId} onChange={(event) => setTrainerId(event.target.value)}><option value="">Select trainer</option>
            {group.trainers.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}</select></label>
          {!group.trainers.length && <p className="training-error">No active manager in the reporting chain has completed every training version in this group.</p>}</>}
        <label>Days after assignment<input type="number" min={1} max={365} value={days} required onChange={(event) => setDays(event.target.value)} /></label>
        <label className="training-retrain"><input type="checkbox" checked={retrain} onChange={(event) => setRetrain(event.target.checked)} /> Require retraining instead of reusing equivalent assignments</label>
        <button className="button-primary" disabled={pending || !group || !trainerId}>Assign group</button>
      </form>
    </TeamDialog>
  </div>;
}
