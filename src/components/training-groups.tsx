"use client";

import Link from "next/link";
import { createElement, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { trainingAction } from "@/app/actions/training";
import { useConfirmation } from "@/components/confirmation-dialog";
import { TeamAppearancePicker } from "@/components/team-appearance-picker";
import { TeamDialog } from "@/components/team-dialog";
import { RoleBadge } from "@/components/role-badge";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import type { TrainingWorkspace } from "@/lib/training";

type Group = TrainingWorkspace["trainingGroups"][number];
type Definition = TrainingWorkspace["definitions"][number];
type Editor = { id: number | null; name: string; description: string; icon: string; color: string; active: boolean; trainingIds: number[] };

export function TrainingGroupsView({ data, employeesAvailable }: { data: TrainingWorkspace; employeesAvailable: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, confirmationDialog } = useConfirmation();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [viewing, setViewing] = useState<Group | null>(null);
  const [assigning, setAssigning] = useState<Group | null>(null);
  const [search, setSearch] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    if (!message || message.error) return;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);
  function edit(group?: Group, duplicate = false) {
    setMessage(null); setSearch("");
    setEditor(group ? { id: duplicate ? null : group.id, name: duplicate ? `${group.name} copy`.slice(0, 100) : group.name,
      description: group.description, icon: group.icon, color: group.color, active: duplicate || group.active, trainingIds: [...group.trainingIds] }
      : { id: null, name: "", description: "", icon: "users", color: "#6366F1", active: true, trainingIds: [] });
  }
  function save(value: Editor) {
    startTransition(async () => {
      try {
        const result = await trainingAction({ operation: "group_save", groupId: value.id, name: value.name, description: value.description,
          icon: value.icon, color: value.color, active: value.active, trainingIds: value.trainingIds });
        if (result.error || !result.success) { setMessage({ text: result.error ?? "Unable to save the group.", error: true }); return; }
        setEditor(null); setMessage({ text: "Training group saved.", error: false }); router.refresh();
      } catch (error) {
        console.error("Unable to save training group:", error);
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  async function archive(group: Group) {
    if (!await confirm({ title: group.active ? "Archive training group?" : "Reactivate training group?",
      description: "Existing employee requirements remain unchanged.", confirmLabel: group.active ? "Archive" : "Reactivate" })) return;
    save({ ...group, id: group.id, active: !group.active });
  }
  const definitions = new Map<number, Definition>(data.definitions.map((item) => [item.id, item]));
  const availableTraining = data.definitions.filter((item) => item.active && !editor?.trainingIds.includes(item.id) &&
    `${item.name} ${item.instructions}`.toLowerCase().includes(search.trim().toLowerCase()));
  if (!data.groupsInstalled) return <section className="training-section">
    <h2>Training Groups</h2><p className="training-error" role="status">Training Groups are not installed. Apply the Training Groups migration.</p>
  </section>;
  return <section className="training-section">
    {confirmationDialog}
    {message && !editor && <p className={message.error ? "training-error" : "training-toast"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    <div className="training-section-title"><div><h2>Training Groups</h2><p>Collections of reusable training.</p></div>
      <button type="button" className="button-primary" onClick={() => edit()}>Create group</button></div>
    {!employeesAvailable && <p className="training-empty">Assigning groups requires access to Employees.</p>}
    <div className="training-list">{data.trainingGroups.map((group) => <article className="training-card" key={group.id}>
      <div className="training-card-header"><span className="training-group-icon" style={{ color: getTeamColor(group.color), backgroundColor: `${getTeamColor(group.color)}1a` }}>{createElement(getTeamIcon(group.icon), { size: 20, "aria-hidden": true })}</span>
        <div className="training-group-title"><h3>{group.name}</h3><p>{group.description || "No description."}</p>
          <p>{group.trainingIds.length} trainings · {group.employeeCount} employees in your scope · {group.active ? "Active" : "Archived"}</p></div>
        <details className="training-menu"><summary aria-label={`Manage ${group.name}`}>•••</summary><div>
          <button type="button" onClick={() => setViewing(group)}>View</button>
          <button type="button" onClick={() => edit(group)}>Edit</button>
          <button type="button" onClick={() => edit(group, true)}>Duplicate</button>
          {group.active && employeesAvailable && <button type="button" onClick={() => { setEmployeeSearch(""); setAssigning(group); }}>Assign to employee</button>}
          <button type="button" disabled={pending} onClick={() => void archive(group)}>{group.active ? "Archive" : "Reactivate"}</button>
        </div></details></div>
    </article>)}</div>
    {!data.trainingGroups.length && <p className="training-empty">No training groups in this store.</p>}
    <TeamDialog open={editor !== null} title={editor?.id ? "Edit training group" : "Create training group"} onClose={() => !pending && setEditor(null)} wide>
      {editor && <form className="training-form training-dialog" onSubmit={(event) => { event.preventDefault(); save(editor); }}>
        {message?.error && <p className="training-error" role="alert">{message.text}</p>}
        <label>Name<input required maxLength={100} value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
        <label>Description<textarea maxLength={2000} value={editor.description} onChange={(event) => setEditor({ ...editor, description: event.target.value })} /></label>
        <TeamAppearancePicker label="Group appearance" icon={editor.icon} color={editor.color} disabled={pending}
          onIconChange={(icon) => setEditor({ ...editor, icon })} onColorChange={(color) => setEditor({ ...editor, color })} />
        {!/^#[0-9a-f]{6}$/i.test(editor.color) && <p className="training-error" role="alert">Enter a six-digit hex color.</p>}
        <section className="training-group-picker" aria-label="Included training">
          <div className="training-group-picker-heading"><div><strong>Included training</strong><p>Arrange training in the order it should be completed.</p></div>
            <span className="training-group-count">{editor.trainingIds.length} selected</span></div>
          {editor.trainingIds.length ? <ol className="training-group-order">{editor.trainingIds.map((id, index) => {
            const training = definitions.get(id);
            const name = training?.name ?? "Unavailable training";
            return <li className="training-group-item" key={id}>
              <span className="training-group-position">{index + 1}</span><span className="training-group-item-name"><strong>{name}</strong>
                {training && !training.active && <small>Archived</small>}</span>
              <div className="training-group-item-actions">
                <button type="button" disabled={pending || index === 0} onClick={() => { const items = [...editor.trainingIds]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; setEditor({ ...editor, trainingIds: items }); }} aria-label={`Move ${name} up`}><ChevronUp size={16} /></button>
                <button type="button" disabled={pending || index === editor.trainingIds.length - 1} onClick={() => { const items = [...editor.trainingIds]; [items[index + 1], items[index]] = [items[index], items[index + 1]]; setEditor({ ...editor, trainingIds: items }); }} aria-label={`Move ${name} down`}><ChevronDown size={16} /></button>
                <button type="button" disabled={pending} onClick={() => setEditor({ ...editor, trainingIds: editor.trainingIds.filter((item) => item !== id) })} aria-label={`Remove ${name}`}><X size={16} /></button>
              </div>
            </li>;
          })}</ol> : <p className="training-group-picker-empty">No training selected yet.</p>}
        </section>
        <section className="training-group-picker" aria-label="Add training">
          <div className="training-group-picker-heading"><div><strong>Add training</strong><p>Choose existing training from your library.</p></div></div>
          <label>Search training<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search training" /></label>
          {availableTraining.length ? <div className="training-group-options">{availableTraining.map((item) =>
            <button type="button" className="training-group-option" key={item.id} disabled={pending}
              onClick={() => setEditor({ ...editor, trainingIds: [...editor.trainingIds, item.id] })}>
              <span className="training-group-option-icon"><BookOpen size={17} /></span>
              <span className="training-group-option-text"><strong>{item.name}</strong>{item.instructions && <small>{item.instructions}</small>}</span>
              <span className="training-group-option-add"><Plus size={16} /> Add</span>
            </button>)}</div> : <p className="training-group-picker-empty">{search.trim() ? "No available training matches your search." : "No more active training to add."}</p>}
        </section>
        <div className="directory-dialog-actions"><button type="button" className="button-outline" disabled={pending} onClick={() => setEditor(null)}>Cancel</button>
          <button className="button-primary" disabled={pending || !/^#[0-9a-f]{6}$/i.test(editor.color)}>{pending ? "Saving…" : "Save group"}</button></div>
      </form>}
    </TeamDialog>
    <TeamDialog open={viewing !== null} title={viewing?.name ?? "Training group"} onClose={() => setViewing(null)}>
      {viewing && <div><p>{viewing.description}</p><ol>{viewing.trainingIds.map((id) => <li key={id}>{definitions.get(id)?.name ?? "Unavailable training"}</li>)}</ol></div>}
    </TeamDialog>
    <TeamDialog open={assigning !== null && employeesAvailable} title="Choose an employee" onClose={() => setAssigning(null)}>
      {assigning && employeesAvailable && <div className="training-form training-dialog"><label>Search employees<input value={employeeSearch} onChange={(event) => setEmployeeSearch(event.target.value)} /></label>
        <div className="training-targets">{data.candidates.filter((person) => person.name.toLowerCase().includes(employeeSearch.trim().toLowerCase())).map((person) =>
          <Link className="training-exclusion-row" key={person.id} href={`/employees/${person.id}?trainingGroup=${assigning.id}#training`}>
            <span className="training-avatar training-avatar-small">{person.name.slice(0, 1)}</span><span>{person.name}</span><RoleBadge name={person.roleName} /></Link>)}</div>
      </div>}
    </TeamDialog>
  </section>;
}
