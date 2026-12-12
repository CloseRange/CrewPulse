"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createElement, useState, useTransition } from "react";
import { CircleUserRound, MoreHorizontal, Plus, Search, Star, Users } from "lucide-react";
import { manageTeam } from "@/app/actions/teams";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import { RoleBadge } from "@/components/role-badge";
import { TeamAppearanceForm, type TeamDetails } from "@/components/team-appearance-form";
import { TeamDialog } from "@/components/team-dialog";
import { initials } from "@/components/team-member-picker";
import type { WorkspaceContext } from "@/lib/authorization";
import { hasPermission } from "@/lib/permissions";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import { pointsLabel, teamStatistics } from "@/lib/team-statistics";
import type { Team, TeamDirectory } from "@/lib/team-types";
import "./team-workspace.css";

type Change =
  | { operation: "create"; name: string; description: string; color: string; icon: string; leaderId: number }
  | { operation: "edit"; teamId: number; name: string; description: string; color: string | null; icon: string | null }
  | { operation: "deactivate" | "reactivate"; teamId: number }
  | { operation: "add_members"; teamId: number; userIds: number[] };

export function TeamDirectoryView({ directory, workspace, employeesAvailable }: {
  directory: TeamDirectory; workspace: WorkspaceContext; employeesAvailable: boolean;
}) {
  const { displayPermissions, workspace: liveWorkspace, loading } = usePermissions();
  const actual = workspace.current?.permissions ?? [];
  const can = (permission: string) => !loading && liveWorkspace.current?.store.id === workspace.current?.store.id &&
    liveWorkspace.user.id === workspace.user.id && hasPermission(actual, permission) &&
    hasPermission(liveWorkspace.current?.permissions ?? [], permission) && hasPermission(displayPermissions, permission);
  const router = useRouter();
  const { confirm, confirmationDialog } = useConfirmation();
  const [tab, setTab] = useState<"teams" | "unassigned">("teams");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [role, setRole] = useState("");
  const [dialog, setDialog] = useState<"create" | "edit" | "assign" | null>(null);
  const [editing, setEditing] = useState<Team | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const activeTeams = directory.teams.filter((team) => team.isActive);
  const activePeople = directory.employees.filter((person) => person.active);
  const storePoints = teamStatistics(activePeople);
  const coverage = activePeople.length ? Math.round((activePeople.length - directory.unassigned.length) / activePeople.length * 100) : 0;
  const leaders = activePeople.filter((person) => person.canManage);
  const allowedTeams = activeTeams.filter((team) => team.canManage);
  const selectable = directory.unassigned.filter((person) => person.canManage);
  const validSelected = selected.filter((id) => selectable.some((person) => person.id === id));
  const filteredTeams = directory.teams.filter((team) => (status === "all" || team.isActive === (status === "active")) &&
    `${team.name} ${team.leaderName}`.toLowerCase().includes(query.trim().toLowerCase()));
  const filteredPeople = directory.unassigned.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!role || String(person.roleId) === role));
  const roles = [...new Map(directory.unassigned.filter((person) => person.roleId !== null).map((person) => [person.roleId, person.roleName])).entries()];

  async function submit(change: Change, confirmation?: ConfirmationOptions) {
    if (pending || loading) return;
    if (confirmation && !await confirm(confirmation)) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await manageTeam(change);
        if (result.error) { setMessage({ text: result.error, error: true }); return; }
        if (!result.success || (change.operation === "create" && !result.teamId)) {
          setMessage({ text: "The team change could not be saved.", error: true }); return;
        }
        setDialog(null); setSelected([]); setMessage({ text: result.success, error: false }); router.refresh();
        if (change.operation === "create" && result.teamId) router.push(`/teams/${result.teamId}`);
      } catch {
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  function save(details: TeamDetails) {
    if (editing) void submit({ operation: "edit", teamId: editing.id, name: details.name, description: details.description, color: details.color, icon: details.icon });
    else if (details.color && details.icon && details.leaderId)
      void submit({ operation: "create", name: details.name, description: details.description, color: details.color, icon: details.icon, leaderId: details.leaderId });
    else setMessage({ text: "Choose a leader and valid team appearance.", error: true });
  }
  return <div className="team-workspace">
    {confirmationDialog}
    <header className="teams-header"><div><h1>Teams</h1><p>Bring people together at {workspace.current?.store.name ?? "your store"}.</p></div>
      {can("teams.create") && <button className="button-primary" type="button" onClick={() => { setEditing(null); setMessage(null); setDialog("create"); }}><Plus size={17} /> Create team</button>}</header>
    <div className="directory-stats">{[
      { label: "Active teams", value: String(activeTeams.length), Icon: Users },
      { label: "Team coverage", value: `${coverage}%`, Icon: CircleUserRound },
      { label: "Unassigned employees", value: String(directory.unassigned.length), Icon: CircleUserRound },
      { label: "Store Applause", value: pointsLabel(storePoints.total), Icon: Star },
    ].map(({ label, value, Icon }) => <div className="directory-stat" key={label}><span className={`directory-stat-icon${Icon === Star ? " team-reward-icon" : ""}`}><Icon size={19} /></span><span><span className="directory-stat-label">{label}</span><strong>{value}</strong></span></div>)}</div>
    {storePoints.total === null && <p className="team-muted">Store Applause is unavailable when a balance is hidden or missing.</p>}
    {message && !dialog && <p className={message.error ? "team-error" : "team-message"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    <div className="directory-tabs" role="tablist" aria-label="Team directory">
      <button role="tab" aria-selected={tab === "teams"} type="button" onClick={() => { setTab("teams"); setQuery(""); }}>Teams</button>
      <button role="tab" aria-selected={tab === "unassigned"} type="button" onClick={() => { setTab("unassigned"); setQuery(""); }}>Unassigned ({directory.unassigned.length})</button>
    </div>
    <div className="teams-toolbar team-directory-toolbar"><label className="directory-search"><Search size={17} />
      <input type="search" aria-label={tab === "teams" ? "Search teams by name or leader" : "Search unassigned employees"} placeholder={tab === "teams" ? "Search teams or leaders" : "Search employees"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {tab === "teams" ? <select aria-label="Filter teams by status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">Active teams</option><option value="inactive">Inactive teams</option><option value="all">All teams</option></select>
        : <select aria-label="Filter unassigned employees by role" value={role} onChange={(event) => setRole(event.target.value)}><option value="">All roles</option>{roles.map(([id, name]) => <option key={id} value={String(id)}>{name}</option>)}</select>}
    </div>
    {tab === "teams" ? <>
      <p className="teams-result-count">{filteredTeams.length} {filteredTeams.length === 1 ? "team" : "teams"}</p>
      {filteredTeams.length ? <div className="teams-grid">{filteredTeams.map((team) => {
        const stats = teamStatistics(team.members);
        const actions = team.canManage && ((team.isActive && can("teams.edit")) || (can("teams.deactivate") && (team.isActive || team.leaderActive)));
        return <article className="teams-card" key={team.id}>
          <div className="teams-card-top"><span className="teams-icon" style={{ color: getTeamColor(team.color), backgroundColor: `${getTeamColor(team.color)}1a` }}>{createElement(getTeamIcon(team.icon), { size: 22, "aria-hidden": true })}</span>
            <span className={`directory-status directory-status-${team.isActive ? "active" : "inactive"}`}><span />{team.isActive ? "Active" : "Inactive"}</span>
            {actions && <details className="team-menu"><summary aria-label={`Actions for ${team.name}`}><MoreHorizontal size={19} /></summary><div>
              {team.isActive && can("teams.edit") && <button type="button" onClick={() => { setEditing(team); setMessage(null); setDialog("edit"); }}>Edit team</button>}
              {can("teams.deactivate") && (team.isActive || team.leaderActive) && <button type="button" className={team.isActive ? "team-danger" : ""} onClick={() => void submit({ operation: team.isActive ? "deactivate" : "reactivate", teamId: team.id }, { title: `${team.isActive ? "Deactivate" : "Reactivate"} team?`, description: `${team.isActive ? "Deactivate" : "Reactivate"} ${team.name}?`, confirmLabel: team.isActive ? "Deactivate" : "Reactivate", variant: team.isActive ? "danger" : "default" })}>{team.isActive ? "Deactivate team" : "Reactivate team"}</button>}
            </div></details>}
          </div>
          <Link className="team-card-link" href={`/teams/${team.id}`}><h2>{team.name}</h2>{team.description && <p className="teams-description">{team.description}</p>}<p className="team-muted">Led by {team.leaderName}</p></Link>
          <div className="team-card-members"><div className="team-avatar-stack">{team.members.filter((person) => person.active).slice(0, 4).map((person) => <span className="directory-avatar" title={person.name} key={person.id}>{initials(person.name)}</span>)}</div><span>{stats.count} active {stats.count === 1 ? "member" : "members"}</span></div>
          <div className="team-card-points"><span><Star size={15} /> {pointsLabel(stats.total)} points</span><span>Avg {pointsLabel(stats.average)}</span></div>
        </article>;
      })}</div> : <div className="teams-empty"><strong>No teams found</strong><p>Try changing your search or filter.</p></div>}
    </> : <section className="team-panel">
      {validSelected.length > 0 && <div className="team-selection"><strong>{validSelected.length} selected</strong>
        {can("teams.manage_members") && <button type="button" className="team-text-button" disabled={!allowedTeams.length} onClick={() => { setMessage(null); setDialog("assign"); }}>Assign to team</button>}
        <button type="button" className="team-text-button" onClick={() => setSelected([])}>Clear</button></div>}
      {filteredPeople.length ? <ul>{filteredPeople.map((person) => <li className="team-member-row" key={person.id}>
        {can("teams.manage_members") && person.canManage && <label className="team-check"><input type="checkbox" aria-label={`Select ${person.name}`}
          checked={validSelected.includes(person.id)} disabled={validSelected.length >= 100 && !validSelected.includes(person.id)}
          onChange={() => setSelected((previous) => previous.includes(person.id) ? previous.filter((id) => id !== person.id) : [...previous, person.id])} /></label>}
        {employeesAvailable && can("employees.view")
          ? <Link className="team-person" href={`/employees/${person.id}`}><span className="directory-avatar">{initials(person.name)}</span><strong>{person.name}</strong></Link>
          : <span className="team-person"><span className="directory-avatar">{initials(person.name)}</span><strong>{person.name}</strong></span>}<RoleBadge name={person.roleName} />
      </li>)}</ul> : <p className="team-muted">No unassigned employees match.</p>}
    </section>}
    <TeamDialog open={dialog === "create" || dialog === "edit"} title={editing ? "Edit team" : "Create team"} wide onClose={() => !pending && setDialog(null)}>
      <TeamAppearanceForm team={editing ?? undefined} leaders={leaders} pending={pending} error={message?.error ? message.text : null} onSubmit={save} onCancel={() => setDialog(null)} />
    </TeamDialog>
    <TeamDialog open={dialog === "assign"} title="Assign employees to a team" onClose={() => !pending && setDialog(null)}>
      <form className="team-simple-form" onSubmit={(event) => { event.preventDefault(); const teamId = Number(new FormData(event.currentTarget).get("teamId"));
        if (allowedTeams.some((team) => team.id === teamId) && validSelected.length) void submit({ operation: "add_members", teamId, userIds: validSelected },
          { title: "Add employees to team?", description: `Add ${validSelected.length} selected ${validSelected.length === 1 ? "employee" : "employees"}? Reporting relationships will not change.`, confirmLabel: "Add members" }); }}>
        <label>Team<select name="teamId" required defaultValue=""><option value="">Select a team</option>{allowedTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
        {message?.error && <p className="team-error" role="alert">{message.text}</p>}
        <div className="directory-dialog-actions"><button type="button" className="button-outline" onClick={() => setDialog(null)}>Cancel</button><button type="submit" className="button-primary" disabled={pending || !validSelected.length}>Assign members</button></div>
      </form>
    </TeamDialog>
  </div>;
}
