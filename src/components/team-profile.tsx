"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createElement, useState, useTransition } from "react";
import { Crown, MoreHorizontal, Plus, Search, Star, Users } from "lucide-react";
import { manageTeam } from "@/app/actions/teams";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import { RoleBadge } from "@/components/role-badge";
import { TeamAppearanceForm, type TeamDetails } from "@/components/team-appearance-form";
import { TeamDialog } from "@/components/team-dialog";
import { initials, TeamMemberPicker } from "@/components/team-member-picker";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import type { PermissionKey } from "@/lib/permission-keys";
import { hasPermission } from "@/lib/permissions";
import { pointsLabel, teamStatistics } from "@/lib/team-statistics";
import type { Team, TeamPerson } from "@/lib/team-types";
import type { getTeamCleaningStats } from "@/lib/cleaning-pool";
import "./team-workspace.css";

type Change =
  | { operation: "edit"; teamId: number; name: string; description: string; color: string | null; icon: string | null }
  | { operation: "deactivate" | "reactivate"; teamId: number }
  | { operation: "assign_leader"; teamId: number; leaderId: number }
  | { operation: "add_members" | "remove_members"; teamId: number; userIds: number[] };

export function TeamProfile({ team, employees, actorId, storeId, storeName, permissions, cleaning, employeesAvailable }: {
  team: Team; employees: TeamPerson[]; actorId: number; storeId: number; storeName: string; permissions: PermissionKey[];
  cleaning: Awaited<ReturnType<typeof getTeamCleaningStats>>;
  employeesAvailable: boolean;
}) {
  const router = useRouter();
  const { workspace, displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const [pending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<"edit" | "leader" | "add" | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const actual = workspace.current?.permissions ?? [];
  const can = (permission: PermissionKey) => workspace.current?.store.id === storeId && workspace.user.id === actorId &&
    !loading && team.canManage && hasPermission(permissions, permission) &&
    hasPermission(actual, permission) && hasPermission(displayPermissions, permission);
  const canEdit = team.isActive && can("teams.edit");
  const canChangeLeader = (team.isActive || !team.leaderActive) && can("teams.assign_leader");
  const canMembers = team.isActive && can("teams.manage_members");
  const canStatus = can("teams.deactivate") && (team.isActive || team.leaderActive);
  const memberIds = new Set(team.members.map((person) => person.id));
  const candidates = employees.filter((person) => person.active && person.canManage && !memberIds.has(person.id));
  const leaders = employees.filter((person) => person.active && person.canManage);
  const leader = employees.find((person) => person.id === team.leaderId);
  const removable = team.members.filter((person) => person.canManage && person.id !== team.leaderId);
  const validSelected = selected.filter((id) => removable.some((person) => person.id === id));
  const stats = teamStatistics(team.members);
  const date = new Date(team.createdAt);
  const dateLabel = Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  const visible = team.members.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()));
  const sorted = visible.filter((person) => person.id !== team.leaderId).sort((a, b) =>
    (b.roleRank ?? -Infinity) - (a.roleRank ?? -Infinity) || a.roleName.localeCompare(b.roleName) || a.name.localeCompare(b.name));
  const groups = new Map<string, TeamPerson[]>();
  for (const person of sorted) {
    const key = `${person.roleId ?? "none"}:${person.roleName}`;
    groups.set(key, [...(groups.get(key) ?? []), person]);
  }

  async function submit(change: Change, confirmation?: ConfirmationOptions) {
    if (pending || loading) return;
    if (confirmation && !await confirm(confirmation)) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await manageTeam(change);
        if (result.error) { setMessage({ text: result.error, error: true }); return; }
        if (!result.success) { setMessage({ text: "The team change could not be saved.", error: true }); return; }
        setMessage({ text: result.success, error: false });
        setDialog(null); setSelected([]); router.refresh();
      } catch {
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  function remove(ids: number[]) {
    void submit({ operation: "remove_members", teamId: team.id, userIds: ids },
      { title: "Remove team members?", description: `Remove ${ids.length} ${ids.length === 1 ? "person" : "people"} from this team? Reporting relationships will not change.`, confirmLabel: "Remove", variant: "danger" });
  }
  function row(person: TeamPerson) {
    const canRemove = canMembers && removable.some((item) => item.id === person.id);
    return <li className="team-member-row" key={person.id}>
      {canRemove && <label className="team-check"><input type="checkbox" aria-label={`Select ${person.name}`}
        checked={validSelected.includes(person.id)} disabled={pending || (validSelected.length >= 100 && !validSelected.includes(person.id))}
        onChange={() => setSelected((previous) => previous.includes(person.id) ? previous.filter((id) => id !== person.id) : [...previous, person.id])} /></label>}
      {employeesAvailable && !loading && workspace.current?.store.id === storeId && workspace.user.id === actorId &&
        hasPermission(permissions, "employees.view") && hasPermission(actual, "employees.view") && hasPermission(displayPermissions, "employees.view")
        ? <Link href={`/employees/${person.id}`} className="team-person"><span className="directory-avatar" aria-hidden="true">{initials(person.name)}</span><strong>{person.name}</strong></Link>
        : <span className="team-person"><span className="directory-avatar" aria-hidden="true">{initials(person.name)}</span><strong>{person.name}</strong></span>}
      <div className="team-member-meta"><RoleBadge name={person.roleName} />
        {person.id === team.leaderId && <span className="team-leader-badge"><Crown size={13} /> Team leader</span>}
        {person.id !== team.leaderId && person.leaderId === team.leaderId && <span className="team-direct-badge">Direct report</span>}
        {!person.active && <span className="team-muted">Inactive</span>}
      </div>
      <span className="team-points" title="Current monthly Applause Points"><Star size={14} /> {pointsLabel(person.applausePoints)}</span>
      {canRemove && <details className="team-menu"><summary aria-label={`Actions for ${person.name}`}><MoreHorizontal size={19} /></summary>
        <div><button type="button" className="team-danger" onClick={() => remove([person.id])}>Remove member</button></div></details>}
    </li>;
  }
  return <div className="team-workspace">
    {confirmationDialog}
    <Link href="/teams" className="team-back">← Back to teams</Link>
    <header className="team-hero">
      <span className="team-hero-icon" style={{ color: getTeamColor(team.color), backgroundColor: `${getTeamColor(team.color)}1a` }}>{createElement(getTeamIcon(team.icon), { size: 27, "aria-hidden": true })}</span>
      <div className="team-hero-copy"><h1>{team.name}</h1>{team.description && <p>{team.description}</p>}
        <small>{storeName} · Created {dateLabel} · {team.isActive ? "Active" : "Inactive"}</small></div>
      {canEdit && <button className="button-outline" type="button" onClick={() => { setMessage(null); setDialog("edit"); }}>Edit team</button>}
      {canStatus && <details className="team-menu"><summary aria-label="Team actions"><MoreHorizontal size={20} /></summary><div>
        <button type="button" className={team.isActive ? "team-danger" : ""} onClick={() => void submit({ operation: team.isActive ? "deactivate" : "reactivate", teamId: team.id },
          { title: `${team.isActive ? "Deactivate" : "Reactivate"} team?`, description: `${team.isActive ? "Deactivate" : "Reactivate"} ${team.name}?`, confirmLabel: team.isActive ? "Deactivate" : "Reactivate", variant: team.isActive ? "danger" : "default" })}>
          {team.isActive ? "Deactivate team" : "Reactivate team"}</button></div></details>}
    </header>
    <div className="team-stat-grid">
      {[{ label: "Active members", value: String(stats.count), Icon: Users }, { label: "Current Applause", value: pointsLabel(stats.total), Icon: Star }, { label: "Average per member", value: pointsLabel(stats.average), Icon: Star }].map(({ label, value, Icon }) =>
        <div className="team-stat" key={label}><Icon size={18} /><span><small>{label}</small><strong>{value}</strong></span></div>)}
    </div>
    {stats.total === null && <p className="team-muted">Applause totals are unavailable when a balance is hidden or missing.</p>}
    {message && <p className={message.error ? "team-error" : "team-message"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    {pending && <p role="status" className="team-muted">Saving changes…</p>}
    <div className="team-workspace-columns">
      <div className="team-workspace-side">
        <section className="team-panel"><h2>Team details</h2><dl className="team-details"><div><dt>Store</dt><dd>{storeName}</dd></div><div><dt>Created</dt><dd>{dateLabel}</dd></div><div><dt>Status</dt><dd>{team.isActive ? "Active" : "Inactive"}</dd></div></dl></section>
        {cleaning && <section className="team-panel"><h2>Cleaning</h2>
          <p>{cleaning.completed} completed this month · {cleaning.applause} Applause Points earned</p>
          <strong>Today&apos;s opportunities</strong>
          <p>{cleaning.today.length ? cleaning.today.join(", ") : "None"}</p>
          <strong>Recent completions</strong>
          {cleaning.recent.length ? <ul>{cleaning.recent.map((item) => <li key={item.id}>{item.name} · {new Intl.DateTimeFormat("en-US",
            { dateStyle: "medium", timeZone: cleaning.timezone }).format(new Date(item.completedAt))}</li>)}</ul> : <p>None yet</p>}
        </section>}
        <section className="team-panel"><div className="team-section-header"><h2>Leadership</h2>{canChangeLeader && <button className="team-text-button" type="button" onClick={() => { setMessage(null); setDialog("leader"); }}>Change leader</button>}</div>
          <div className="team-leader"><span className="directory-avatar" aria-hidden="true">{initials(team.leaderName)}</span><div><strong>{team.leaderName}</strong><div><RoleBadge name={leader?.roleName ?? "Unavailable"} /></div></div></div>
          <span className="team-leader-badge"><Crown size={13} /> Team leader</span>
          {!team.leaderActive && <p className="team-muted">Leader is inactive or unavailable.</p>}
        </section>
      </div>
      <section className="team-panel team-members-panel"><div className="team-section-header"><div><h2>Team members <span className="team-muted">({team.members.length})</span></h2></div>
        {canMembers && <button className="button-primary" type="button" onClick={() => { setMessage(null); setDialog("add"); }}><Plus size={16} /> Add members</button>}</div>
        <label className="directory-search team-member-search"><Search size={16} /><input type="search" aria-label="Search team members" placeholder="Search members" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {validSelected.length > 0 && <div className="team-selection"><strong>{validSelected.length} selected</strong><button type="button" className="team-text-button team-danger" disabled={pending} onClick={() => remove(validSelected)}>Remove selected</button><button type="button" className="team-text-button" onClick={() => setSelected([])}>Clear</button></div>}
        {visible.some((person) => person.id === team.leaderId) && <div className="team-member-group"><h3>Team leader</h3><ul>{visible.filter((person) => person.id === team.leaderId).map(row)}</ul></div>}
        {[...groups.values()].map((people) => <div className="team-member-group" key={`${people[0].roleId}:${people[0].roleName}`}><h3>{people[0].roleName}</h3><ul>{people.map(row)}</ul></div>)}
        {!visible.length && <p className="team-muted">No members match your search.</p>}
      </section>
    </div>
    <TeamDialog open={dialog === "edit"} title="Edit team" wide onClose={() => !pending && setDialog(null)}>
      <TeamAppearanceForm team={team} leaders={leaders} pending={pending} error={message?.error ? message.text : null} onCancel={() => setDialog(null)}
        onSubmit={(details: TeamDetails) => void submit({ operation: "edit", teamId: team.id, name: details.name, description: details.description, color: details.color, icon: details.icon })} />
    </TeamDialog>
    <TeamDialog open={dialog === "leader"} title="Change team leader" onClose={() => !pending && setDialog(null)}>
      <form className="team-simple-form" onSubmit={(event) => { event.preventDefault(); const id = Number(new FormData(event.currentTarget).get("leaderId"));
        if (leaders.some((person) => person.id === id)) void submit({ operation: "assign_leader", teamId: team.id, leaderId: id },
          { title: "Change team leader?", description: "The new leader will be added to the team. Reporting relationships and existing members will not change.", confirmLabel: "Change leader" }); }}>
        <label>New leader<select name="leaderId" required defaultValue=""><option value="">Select a leader</option>{leaders.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.roleName}</option>)}</select></label>
        {message?.error && <p className="team-error" role="alert">{message.text}</p>}
        <div className="directory-dialog-actions"><button type="button" className="button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button-primary" disabled={pending || !leaders.length}>Change leader</button></div>
      </form>
    </TeamDialog>
    <TeamDialog open={dialog === "add"} title="Add team members" wide onClose={() => !pending && setDialog(null)}>
      <TeamMemberPicker people={candidates} leaderId={team.leaderId} leaderName={team.leaderName} pending={pending}
        error={message?.error ? message.text : null} onCancel={() => setDialog(null)}
        onSubmit={(ids) => void submit({ operation: "add_members", teamId: team.id, userIds: ids })} />
    </TeamDialog>
  </div>;
}
