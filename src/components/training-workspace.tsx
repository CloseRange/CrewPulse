"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, GraduationCap, Users } from "lucide-react";
import { trainingAction } from "@/app/actions/training";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import { RoleBadge } from "@/components/role-badge";
import { TeamDialog } from "@/components/team-dialog";
import { TrainingGroupsView } from "@/components/training-groups";
import { MyLearning, TrainingGroupRows, TrainingRow } from "@/components/training-learning";
import { hasPermission } from "@/lib/permissions";
import { crewTrainingStatus, trainingNotifications } from "@/lib/training-notifications";
import type { TrainingWorkspace } from "@/lib/training";
import "./training-workspace.css";

type Assignment = TrainingWorkspace["assignments"][number];
type Definition = TrainingWorkspace["definitions"][number];
type Preview = NonNullable<Awaited<ReturnType<typeof trainingAction>>["preview"]>;
type Tab = "learning" | "trainees" | "management";

const labels: Record<Assignment["status"], string> = {
  locked: "Locked", available: "Available", awaiting_confirmation: "Awaiting confirmation",
  completed: "Completed", disputed: "Disputed", exempt: "Exempt", cancelled: "Cancelled",
};

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function Status({ assignment, now }: { assignment: Assignment; now: number }) {
  const overdue = assignment.deadlineAt && now > Date.parse(assignment.deadlineAt) &&
    ["available", "awaiting_confirmation", "disputed"].includes(assignment.status);
  return <span className="training-status-line"><span className={`training-status training-status-${assignment.status}`}>{labels[assignment.status]}</span>
    {overdue && <span className="training-overdue">Overdue</span>}</span>;
}

function orderedAssignments(items: Assignment[]) {
  const ids = new Set(items.map((item) => item.id));
  const result: { assignment: Assignment; depth: number }[] = [];
  function visit(parent: number | null, depth: number) {
    for (const assignment of items.filter((item) => (item.parentId === parent || (parent === null && item.parentId !== null && !ids.has(item.parentId))))) {
      if (result.some((item) => item.assignment.id === assignment.id)) continue;
      result.push({ assignment, depth });
      visit(assignment.id, depth + 1);
    }
  }
  visit(null, 0);
  return result;
}

function rolloutStatus(items: Assignment[]): "active" | "completed" | "cancelled" {
  if (items.some((item) => item.parentId === null && item.status === "cancelled")) return "cancelled";
  if (items.length && items.every((item) => ["completed", "exempt", "cancelled"].includes(item.status))) return "completed";
  return "active";
}

export function TrainingCompletion({ name, completion }: { name: string; completion: NonNullable<Definition["completion"]> }) {
  const complete = completion.total > 0 && completion.completed === completion.total;
  return <div className={`training-library-completion${complete ? " complete" : ""}`}>
    {completion.total > 0 ? <>
      <strong>{Math.floor(completion.completed * 100 / completion.total)}% complete</strong>
      <span>{completion.completed} of {completion.total} active employees · {completion.scope === "store" ? "Store-wide" : "Your scope"}</span>
      <progress value={completion.completed} max={completion.total} aria-label={`${name} completion`} />
    </> : <span>No active employees in {completion.scope === "store" ? "this store" : "your scope"}.</span>}
  </div>;
}

export function TrainingWorkspaceView({ data, initialAssignment = null, initialView, employeesAvailable }: {
  data: TrainingWorkspace; initialAssignment?: number | null; initialView?: string; employeesAvailable: boolean;
}) {
  const router = useRouter();
  const { workspace, displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const [pending, startTransition] = useTransition();
  const initialTrainee = data.assignments.find((item) => item.id === initialAssignment && item.userActive &&
    item.trainerId === data.actorId && item.userId !== data.actorId);
  const [tab, setTab] = useState<Tab>(initialTrainee || initialView === "crew" ? "trainees" : "learning");
  const [managementTab, setManagementTab] = useState<"library" | "groups" | "rollouts">("library");
  const [librarySearch, setLibrarySearch] = useState("");
  const [rolloutFilter, setRolloutFilter] = useState<"active" | "completed" | "cancelled">("active");
  const [rolloutDetails, setRolloutDetails] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [definitionView, setDefinitionView] = useState<Definition | null>(null);
  const [definitionEdit, setDefinitionEdit] = useState<Definition | null>(null);
  const [editMaterials, setEditMaterials] = useState<{ label: string; url: string }[]>([]);
  const [addToGroup, setAddToGroup] = useState<Definition | null>(null);
  const [crewFilter, setCrewFilter] = useState<"current" | "all">("current");
  const [crewDetailId, setCrewDetailId] = useState<number | null>(initialTrainee?.id ?? null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [exclusions, setExclusions] = useState<number[]>([]);
  const [exclusionDraft, setExclusionDraft] = useState<number[]>([]);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const [exclusionSearch, setExclusionSearch] = useState("");
  const [exclusionRole, setExclusionRole] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [trainingId, setTrainingId] = useState("");
  const [days, setDays] = useState("7");
  const [reassign, setReassign] = useState<Assignment | null>(null);
  const [now, setNow] = useState(data.asOf);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!message || message.error) return;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);
  const matches = !loading && workspace.current?.store.id === data.storeId && workspace.user.id === data.actorId;
  const manager = matches && data.manager && hasPermission(workspace.current?.permissions ?? [], "training.manage") &&
    hasPermission(displayPermissions, "training.manage");
  const activeAssignments = data.assignments.filter((item) => item.userActive);
  const learning = activeAssignments.filter((item) => item.userId === data.actorId);
  const trainees = activeAssignments.filter((item) => item.trainerId === data.actorId && item.userId !== data.actorId);
  const groups = [...new Map([...data.directReports, ...trainees.map((item) => ({ id: item.userId, name: item.userName, role: item.roleName }))].map((person) => [person.id, person])).values()]
    .sort((a, b) => {
      const score = (id: number) => {
        const status = crewTrainingStatus(trainees.filter((item) => item.userId === id), now);
        return status.kind === "action" ? (status.overdue ? 3 : 2) : status.kind === "awaiting" ? 1 : 0;
      };
      return score(b.id) - score(a.id) || a.name.localeCompare(b.name);
    });
  const notices = trainingNotifications(activeAssignments, data.actorId, now);
  const crewDetail = trainees.find((item) => item.id === crewDetailId);
  const selectedConduct = selected.filter((id) => trainees.some((item) => item.id === id && item.status === "available"));
  const detailRollout = data.rollouts.find((rollout) => rollout.id === rolloutDetails && rollout.canManage);
  const detailItems = detailRollout ? activeAssignments.filter((item) => item.rolloutId === detailRollout.id) : [];

  async function submit(value: unknown, options?: ConfirmationOptions, isPreview = false) {
    if (pending || !matches) return;
    if (options && !await confirm(options)) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await trainingAction(value);
        if (result.error) { setMessage({ text: result.error, error: true }); return; }
        if (isPreview) {
          if (!result.preview) { setMessage({ text: "The rollout preview was not returned.", error: true }); return; }
          setPreview(result.preview);
        } else if (result.success) {
          setSelected([]); setReassign(null);
          if ((value as { operation?: string }).operation === "create") setCreateOpen(false);
          if ((value as { operation?: string }).operation === "update") setDefinitionEdit(null);
          if ((value as { operation?: string }).operation === "group_save") setAddToGroup(null);
          if ((value as { operation?: string }).operation === "cascade_launch") { setExclusions([]); setPreview(null); setLaunchOpen(false); }
          setMessage({ text: result.success, error: false }); router.refresh();
        } else setMessage({ text: "The training change could not be saved.", error: true });
      } catch (error) {
        console.error("Unable to submit training change:", error);
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  function action(operation: string, ids: number[], title: string, description: string, danger = false) {
    void submit({ operation, ids }, { title, description, confirmLabel: title.replace("?", ""), variant: danger ? "danger" : "default" });
  }
  if (!matches) return <p role="status">Loading training for the selected store…</p>;

  return <div className="training-workspace">
    {confirmationDialog}
    <header className="training-header"><div><p>TEAM DEVELOPMENT</p><h1>Training</h1><span>Learn, teach, and follow progress across your team.</span></div><GraduationCap size={30} /></header>
    <nav className="training-tabs" aria-label="Training sections">
      <button type="button" aria-current={tab === "learning" ? "page" : undefined} onClick={() => setTab("learning")}>My Learning {notices.learning > 0 && <span className={`training-badge${notices.learningOverdue ? " overdue" : ""}`}>{notices.learning}</span>}</button>
      <button type="button" aria-current={tab === "trainees" ? "page" : undefined} onClick={() => setTab("trainees")}>My Crew {notices.crew > 0 && <span className={`training-badge${notices.crewOverdue ? " overdue" : ""}`}>{notices.crew}</span>}</button>
      {manager && <button type="button" aria-current={tab === "management" ? "page" : undefined} onClick={() => setTab("management")}>Training Management</button>}
    </nav>
    {message && <p className={message.error ? "training-error" : "training-toast"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    {pending && <p role="status" className="training-muted">Saving…</p>}
    {tab === "learning" && <MyLearning assignments={learning} groups={data.assignedGroups} actorId={data.actorId}
      timezone={data.timezone} now={now} pending={pending} action={action} initialAssignment={initialAssignment} />}
    {tab === "trainees" && <section className="training-section">
      <div className="training-section-title"><div><h2>My Crew</h2><p>Your direct reports and other assigned trainees.</p></div><Users size={19} /></div>
      <label className="training-filter">Show <select value={crewFilter} onChange={(event) => setCrewFilter(event.target.value as typeof crewFilter)}>
        <option value="current">Current training</option><option value="all">Include training history</option></select></label>
      {selectedConduct.length > 0 && <div className="training-selection"><strong>{selectedConduct.length} selected</strong>
        <button type="button" className="button-primary" disabled={pending} onClick={() => action("conduct", selectedConduct, "Mark conducted?", "Each recipient must confirm training before their assignment is completed.")}>Mark conducted</button>
        <button type="button" className="training-text-button" onClick={() => setSelected([])}>Clear</button></div>}
      {groups.length ? <div className="training-list">{groups.map((person) => {
        const items = trainees.filter((item) => item.userId === person.id);
        const status = crewTrainingStatus(items, now);
        return <details className="training-trainee" key={person.id}><summary><span className="training-avatar">{initials(person.name)}</span><span className="training-trainee-name"><strong>{person.name}</strong><RoleBadge name={person.role} /></span>
          {status.kind === "action" ? <span className={`training-crew-status${status.overdue ? " training-relative-overdue" : ""}`}>
            {status.overdue ? `${items.filter((item) => ["available", "disputed"].includes(item.status) && item.deadlineAt && Date.parse(item.deadlineAt) < now).length} overdue` : `${status.count} to conduct`}</span> :
            <span className={`training-crew-status training-crew-${status.kind}`}>{status.kind === "complete" ? "All caught up" : status.kind === "awaiting" ? "Awaiting confirmation" : "Locked"}</span>}<ChevronDown size={18} /></summary>
          <div className="training-trainee-items">
            <TrainingGroupRows items={items} groups={data.assignedGroups} userId={person.id}
              include={(item) => crewFilter === "all" || !["completed", "exempt", "cancelled"].includes(item.status)}
              renderRow={(item, groupName) => <div className="training-crew-assignment">
                <TrainingRow item={item} now={now} groupName={groupName} trainerView open={() => setCrewDetailId(item.id)} />
                {item.status === "available" && <div className="training-crew-actions"><label>
                  <input type="checkbox" aria-label={`Select ${item.trainingName}`} checked={selectedConduct.includes(item.id)}
                    disabled={pending || (selectedConduct.length >= 100 && !selectedConduct.includes(item.id))}
                    onChange={() => setSelected((previous) => previous.includes(item.id) ? previous.filter((id) => id !== item.id) : [...previous, item.id])} /></label>
                  <button type="button" className="button-outline" disabled={pending} onClick={() => action("conduct", [item.id], "Mark conducted?", "The recipient must confirm they received this training.")}>Mark conducted</button></div>}
                {item.status === "disputed" && <button type="button" className="button-outline" disabled={pending}
                  onClick={() => action("trainer_reopen", [item.id], "Reopen dispute?", "Conduct the training again; the recipient must still confirm completion.")}>Reopen dispute</button>}
              </div>} />
          </div>
        </details>;
      })}</div> : <p className="training-empty">You have no trainee responsibilities in this store.</p>}
      <TeamDialog open={crewDetail !== undefined} title={crewDetail?.trainingName ?? "Training details"} onClose={() => setCrewDetailId(null)}>
        {crewDetail && <div className="training-detail-dialog"><Status assignment={crewDetail} now={now} />
          <p>Employee: {crewDetail.userName}</p><p>{crewDetail.status === "locked" ? "Deadline starts when unlocked."
            : crewDetail.deadlineAt ? `Due ${new Intl.DateTimeFormat("en-US", { timeZone: data.timezone, dateStyle: "medium", timeStyle: "short" }).format(new Date(crewDetail.deadlineAt))}` : "No deadline"}</p>
          <h3>Instructions</h3><p className="training-instructions">{crewDetail.instructions || "No instructions provided."}</p>
          <ul className="training-materials">{crewDetail.materials.map((material) => <li key={material.id}>
            <a href={material.url} target="_blank" rel="noopener noreferrer">{material.label} ↗</a></li>)}</ul>
        </div>}
      </TeamDialog>
    </section>}
    {tab === "management" && manager && <>
      <nav className="training-tabs training-management-tabs" aria-label="Training management sections">
        <button type="button" aria-current={managementTab === "library" ? "page" : undefined} onClick={() => setManagementTab("library")}>Training Library</button>
        <button type="button" aria-current={managementTab === "groups" ? "page" : undefined} onClick={() => setManagementTab("groups")}>Training Groups</button>
        <button type="button" aria-current={managementTab === "rollouts" ? "page" : undefined} onClick={() => setManagementTab("rollouts")}>Rollouts</button>
      </nav>
      {managementTab === "library" && <section className="training-section">
        <div className="training-section-title"><div><h2>Training Library</h2><p>Reusable training for your store.</p></div>
          <button type="button" className="button-primary" onClick={() => setCreateOpen(true)}>+ New Training</button></div>
        <label className="training-filter">Search <input className="training-search" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} placeholder="Search training" /></label>
        <div className="training-list">{data.definitions.filter((definition) => `${definition.name} ${definition.instructions}`.toLowerCase().includes(librarySearch.trim().toLowerCase())).map((definition) =>
          <article className="training-card" key={definition.id}><div className="training-card-header"><div><h3>{definition.name}</h3>
            <p className="training-library-preview">{definition.instructions || "No instructions provided."}</p>
            <p><span className={`training-status ${definition.active ? "training-status-completed" : ""}`}>{definition.active ? "Active" : "Archived"}</span>{data.groupsInstalled && <> · {data.trainingGroups.filter((group) => group.trainingIds.includes(definition.id)).length} groups</>}</p></div>
            <div className="training-library-actions">
            {definition.active && <button type="button" className="button-outline" onClick={() => { setTrainingId(String(definition.id)); setPreview(null); setExclusions([]); setLaunchOpen(true); void submit({ operation: "cascade_preview", exclusions: [] }, undefined, true); }}>Launch Rollout</button>}
            <details className="training-menu"><summary aria-label={`Manage ${definition.name}`}>•••</summary><div>
              <button type="button" onClick={() => setDefinitionView(definition)}>View</button>
              {data.groupsInstalled && <button type="button" onClick={() => { setDefinitionEdit(definition); setEditMaterials(definition.materials.map(({ label, url }) => ({ label, url }))); }}>Edit</button>}
              {data.groupsInstalled && definition.active && <button type="button" onClick={() => setAddToGroup(definition)}>Add to group</button>}
              {data.groupsInstalled && <button type="button" onClick={() => void submit({ operation: "update", trainingId: definition.id, name: definition.name,
                instructions: definition.instructions, materials: definition.materials.map(({ label, url }) => ({ label, url })), active: !definition.active },
                { title: definition.active ? "Archive training?" : "Reactivate training?", description: "Existing assignments retain their original training content.", confirmLabel: definition.active ? "Archive" : "Reactivate" })}>{definition.active ? "Archive" : "Reactivate"}</button>}
            </div></details></div></div>
            {definition.completion && <TrainingCompletion name={definition.name} completion={definition.completion} />}
          </article>)}</div>
        {!data.definitions.length && <p className="training-empty">No training definitions in this store.</p>}
      </section>}
      {managementTab === "groups" && <TrainingGroupsView data={data}
        employeesAvailable={employeesAvailable && !loading && workspace.user.id === data.actorId &&
          workspace.current?.store.id === data.storeId && hasPermission(workspace.current.permissions, "employees.view") &&
          hasPermission(displayPermissions, "employees.view")} />}
      {managementTab === "rollouts" && <section className="training-section"><div className="training-section-title"><div><h2>Rollouts</h2><p>Progress is limited to employees in your current authorized scope.</p></div></div>
        <label className="training-filter">Status <select value={rolloutFilter} onChange={(event) => setRolloutFilter(event.target.value as typeof rolloutFilter)}>
          <option value="active">Active</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
        {data.rollouts.filter((rollout) => {
          if (!rollout.canManage) return false;
          const items = activeAssignments.filter((item) => item.rolloutId === rollout.id);
          return rolloutStatus(items) === rolloutFilter;
        }).length ? <div className="training-list">{data.rollouts.filter((rollout) => {
          if (!rollout.canManage) return false;
          const items = activeAssignments.filter((item) => item.rolloutId === rollout.id);
          return rolloutStatus(items) === rolloutFilter;
        }).map((rollout) => {
          const items = activeAssignments.filter((item) => item.rolloutId === rollout.id);
          const title = items[0]?.trainingName ?? data.definitions.find((definition) => definition.id === rollout.trainingId)?.name ?? "Training";
          const completed = items.filter((item) => item.status === "completed").length;
          const outstanding = items.filter((item) => !["completed", "exempt", "cancelled"].includes(item.status)).length;
          const overdue = items.filter((item) => item.deadlineAt && Date.parse(item.deadlineAt) < now && ["available", "awaiting_confirmation", "disputed"].includes(item.status)).length;
          const trainer = items.find((item) => item.userId === rollout.initiatedBy)?.userName ?? "Unavailable employee";
          const percent = items.length ? Math.round(completed / items.length * 100) : 0;
          const launchDate = new Intl.DateTimeFormat("en-US", { timeZone: data.timezone, dateStyle: "medium" }).format(new Date(rollout.createdAt));
          return <article className="training-card training-rollout-card" key={rollout.id}>
            <div className="training-card-header"><div><h3>{title}</h3><p>Launched {launchDate} · {trainer}</p></div>
              <span className={`training-status${rolloutFilter === "completed" ? " training-status-completed" : ""}`}>{rolloutFilter}</span></div>
            <div className="training-rollout-progress"><strong>{percent}% complete</strong><progress value={completed} max={items.length || 1} aria-label={`${title} progress`} /></div>
            <div className="training-rollout-footer"><p>{completed} completed · {outstanding} outstanding · {overdue} overdue</p>
              <button type="button" className="button-outline" onClick={() => setRolloutDetails(rollout.id)}>View Details</button></div>
          </article>;
        })}</div> : <p className="training-empty">No {rolloutFilter} rollouts in your management scope.</p>}
      </section>}
      <TeamDialog open={detailRollout !== undefined} title={detailItems[0]?.trainingName ?? "Rollout details"} onClose={() => setRolloutDetails(null)} wide>
        {detailRollout && <div className="training-rollout"><ul>{orderedAssignments(detailItems).map(({ assignment: item, depth }) => <li key={item.id} style={{ paddingLeft: `${Math.min(depth, 5) * 16}px` }}>
              <div><strong>{item.userName}</strong><small>Trainer: {item.trainerName}</small></div><Status assignment={item} now={now} />
              {item.canManage && ["locked", "available", "awaiting_confirmation", "disputed"].includes(item.status) && <details className="training-menu"><summary aria-label={`Manage ${item.userName}'s training`}>•••</summary><div>
                {item.status === "disputed" && <button type="button" onClick={() => action("reopen", [item.id], "Reopen training?", "The trainer must conduct training again and the recipient must confirm.")}>Reopen dispute</button>}
                {item.parentId !== null && item.status !== "disputed" && <button type="button" onClick={() => setReassign(item)}>Reassign trainer</button>}
                {item.parentId !== null && <button type="button" onClick={() => action("exempt", [item.id], "Exempt training?", "This does not unlock the employee's descendants.", true)}>Mark exempt</button>}
                <button type="button" onClick={() => action("cancel", [item.id], "Cancel training?", "This does not unlock the employee's descendants.", true)}>Cancel assignment</button>
              </div></details>}
            </li>)}</ul></div>}
      </TeamDialog>
      <TeamDialog open={createOpen} title="Create training" onClose={() => !pending && setCreateOpen(false)}>
        <form className="training-form training-dialog" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget);
          void submit({ operation: "create", name: form.get("name"), instructions: form.get("instructions"), label: form.get("label"), url: form.get("url") }); }}>
          {message?.error && <p className="training-error" role="alert">{message.text}</p>}
          <label>Name<input name="name" required maxLength={100} /></label>
          <label>Instructions<textarea name="instructions" rows={3} maxLength={10000} /></label>
          <label>Resource Name<input name="label" maxLength={100} /></label>
          <label>Resource Link<input name="url" type="url" maxLength={2000} placeholder="https://" /></label>
          <button className="button-primary" disabled={pending}>Create training</button>
        </form>
      </TeamDialog>
      <TeamDialog open={definitionView !== null} title={definitionView?.name ?? "Training"} onClose={() => setDefinitionView(null)}>
        {definitionView && <div><p className="training-instructions">{definitionView.instructions || "No instructions provided."}</p>
          <ul className="training-materials">{definitionView.materials.map((material) => <li key={material.id}><a href={material.url} target="_blank" rel="noopener noreferrer">{material.label} ↗</a></li>)}</ul></div>}
      </TeamDialog>
      <TeamDialog open={definitionEdit !== null} title="Edit training" onClose={() => !pending && setDefinitionEdit(null)} wide>
        {definitionEdit && <form className="training-form training-dialog" onSubmit={(event) => {
          event.preventDefault(); const form = new FormData(event.currentTarget);
          void submit({ operation: "update", trainingId: definitionEdit.id, name: form.get("name"), instructions: form.get("instructions"),
            materials: editMaterials, active: definitionEdit.active });
        }}>
          {message?.error && <p className="training-error" role="alert">{message.text}</p>}
          <label>Name<input name="name" required maxLength={100} defaultValue={definitionEdit.name} /></label>
          <label>Instructions<textarea name="instructions" rows={4} maxLength={10000} defaultValue={definitionEdit.instructions} /></label>
          {editMaterials.map((material, index) => <div className="training-group-fields" key={index}>
            <label>Resource Name<input value={material.label} maxLength={100} required onChange={(event) => setEditMaterials(editMaterials.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} /></label>
            <label>Resource Link<input type="url" value={material.url} maxLength={2000} required onChange={(event) => setEditMaterials(editMaterials.map((item, i) => i === index ? { ...item, url: event.target.value } : item))} /></label>
            <button type="button" className="training-text-button" onClick={() => setEditMaterials(editMaterials.filter((_, i) => i !== index))}>Remove resource</button>
          </div>)}
          <button type="button" className="button-outline" disabled={editMaterials.length >= 50} onClick={() => setEditMaterials([...editMaterials, { label: "", url: "" }])}>Add resource</button>
          <button className="button-primary" disabled={pending}>Save training</button>
        </form>}
      </TeamDialog>
      <TeamDialog open={addToGroup !== null} title="Add to training group" onClose={() => !pending && setAddToGroup(null)}>
        {addToGroup && <div className="training-list">{message?.error && <p className="training-error" role="alert">{message.text}</p>}
          {data.trainingGroups.filter((group) => group.active && !group.trainingIds.includes(addToGroup.id)).map((group) =>
            <button type="button" className="training-exclusion-row" key={group.id} disabled={pending} onClick={() => void submit({
              operation: "group_save", groupId: group.id, name: group.name, description: group.description, icon: group.icon, color: group.color,
              trainingIds: [...group.trainingIds, addToGroup.id], active: group.active,
            })}>{group.name}</button>)}
          {!data.trainingGroups.some((group) => group.active && !group.trainingIds.includes(addToGroup.id)) && <p className="training-empty">No available groups.</p>}
        </div>}
      </TeamDialog>
      <TeamDialog open={launchOpen} title="Launch rollout" onClose={() => !pending && setLaunchOpen(false)} wide>
          <div className="training-form">
            <label>Training<select value={trainingId} onChange={(event) => setTrainingId(event.target.value)}><option value="">Select training</option>{data.definitions.filter((definition) => definition.active).map((definition) => <option key={definition.id} value={definition.id}>{definition.name}</option>)}</select></label>
            <label>Days after each unlock<input type="number" min={1} max={365} value={days} onChange={(event) => setDays(event.target.value)} /></label>
            <p className="training-muted">Initiating trainer: {[workspace.user.first_name, workspace.user.last_name].filter(Boolean).join(" ") || "You"}. Each branch unlocks only after its trainer completes training.</p>
            {message?.error && <p className="training-error" role="alert">{message.text}</p>}
            {!preview && <button className="button-outline" type="button" disabled={pending} onClick={() => void submit({ operation: "cascade_preview", exclusions }, undefined, true)}>Refresh preview</button>}
            {preview && <div className="training-preview"><strong>Employee audience</strong>
              <p>All eligible employees — {preview.filter((person) => person.depth > 0 && !person.excluded).length} included · {preview.filter((person) => person.excluded).length} exempted</p>
              <button type="button" className="button-outline" disabled={pending} onClick={() => { setExclusionDraft(exclusions); setExclusionSearch(""); setExclusionRole(""); setExclusionsOpen(true); }}>Manage Exemptions</button>
              {preview.some((person) => person.conflict) && <ul className="training-preview-conflicts">{preview.filter((person) => person.conflict).map((person) => <li key={person.user_id}>{person.name} · {person.conflict}</li>)}</ul>}
              <details><summary>View reporting paths</summary><ol>{preview.map((person) => <li key={person.user_id} style={{ paddingLeft: `${Math.max(0, Math.min(person.depth - 1, 5)) * 14}px` }}>{person.name} <span>· {person.role_name}{person.excluded ? " · Excluded" : ""}{person.conflict ? ` · ${person.conflict}` : ""}</span></li>)}</ol></details>
              {preview.some((person) => person.conflict) && <p className="training-error">Resolve reporting path conflicts before launch.</p>}
              <button type="button" className="button-primary" disabled={pending || !trainingId || !days || preview.some((person) => person.conflict) || !preview.some((person) => person.depth > 0 && !person.excluded)} onClick={() => void submit({ operation: "cascade_launch", trainingId: Number(trainingId), days: Number(days), exclusions, preview: [...preview].sort((a, b) => a.user_id - b.user_id).flatMap((person) => [person.user_id, person.leader_id ?? 0, Number(person.excluded), Number(person.conflict !== null)]) },
                { title: "Launch training?", description: "The initial trainer receives training first; each branch unlocks after confirmation.", confirmLabel: "Launch rollout" })}>Launch rollout</button></div>}
          </div>
      </TeamDialog>
      <TeamDialog open={exclusionsOpen} title="Manage exemptions" onClose={() => !pending && setExclusionsOpen(false)} wide>
        <div className="training-form training-dialog">
          <label>Search employees<input value={exclusionSearch} onChange={(event) => setExclusionSearch(event.target.value)} /></label>
          <label>Role<select value={exclusionRole} onChange={(event) => setExclusionRole(event.target.value)}><option value="">All roles</option>
            {[...new Set((preview ?? []).filter((person) => person.depth > 0).map((person) => person.role_name))].sort().map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
          <div className="training-targets">{(preview ?? []).filter((person) => person.depth > 0 && (!exclusionRole || person.role_name === exclusionRole) && person.name.toLowerCase().includes(exclusionSearch.trim().toLowerCase())).map((person) =>
            <button className="training-exclusion-row" type="button" key={person.user_id} aria-pressed={exclusionDraft.includes(person.user_id)}
              onClick={() => setExclusionDraft((previous) => previous.includes(person.user_id) ? previous.filter((id) => id !== person.user_id) : [...previous, person.user_id])}>
              <span className="training-avatar training-avatar-small">{initials(person.name)}</span><span>{person.name}</span><RoleBadge name={person.role_name} /><strong>{exclusionDraft.includes(person.user_id) ? "Excluded" : "Included"}</strong>
            </button>)}</div>
          <button type="button" className="button-primary" disabled={pending} onClick={() => {
            setExclusions(exclusionDraft); setPreview(null); setExclusionsOpen(false);
            void submit({ operation: "cascade_preview", exclusions: exclusionDraft }, undefined, true);
          }}>Apply exclusions</button>
        </div>
      </TeamDialog>
    </>}
    <TeamDialog open={manager && reassign !== null} title="Reassign trainer" onClose={() => !pending && setReassign(null)}>
      {reassign && <form className="training-form training-dialog" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget);
        void submit({ operation: "reassign", ids: [reassign.id], trainerId: Number(form.get("trainer")) },
          { title: "Reassign trainer?", description: "The replacement must be active and have completed this rollout. Any unconfirmed claim is reopened; history is retained.", confirmLabel: "Reassign trainer" }); }}>
        <p>Only completed trainers in this rollout are eligible.</p>
        <label>Replacement trainer<select name="trainer" required defaultValue=""><option value="">Select trainer</option>
          {activeAssignments.filter((item) => item.rolloutId === reassign.rolloutId && item.status === "completed" &&
            item.userId !== reassign.userId && (item.userId === data.actorId || item.canManage))
            .map((item) => <option key={item.id} value={item.userId}>{item.userName}</option>)}</select></label>
        <button className="button-primary" disabled={pending}>Reassign trainer</button>
      </form>}
    </TeamDialog>
  </div>;
}
