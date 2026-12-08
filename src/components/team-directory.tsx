"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleUserRound, Plus, Search, Users, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { manageTeam } from "@/app/actions/teams";
import { TeamAppearancePicker } from "@/components/team-appearance-picker";
import { usePermissions } from "@/components/permission-context";
import type { WorkspaceContext } from "@/lib/authorization";
import { hasPermission } from "@/lib/permissions";
import { getTeamColor, getTeamIcon, teamColors } from "@/lib/team-appearance";
import type { TeamDirectory } from "@/lib/team-types";
import "./team-directory.css";

export function TeamDirectoryView({ directory, workspace }: { directory: TeamDirectory; workspace: WorkspaceContext }) {
  const { displayPermissions } = usePermissions();
  const canCreate = hasPermission(workspace.current?.permissions ?? [], "teams.create")
    && hasPermission(displayPermissions, "teams.create");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [icon, setIcon] = useState("users");
  const [color, setColor] = useState(teamColors[0]);
  const [pending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open, canCreate]);
  const eligibleLeaders = directory.employees.filter((employee) => employee.active && employee.canManage);
  const filtered = directory.teams.filter((team) =>
    (status === "all" || team.isActive === (status === "active")) &&
    `${team.name} ${team.leaderName}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const active = directory.teams.filter((team) => team.isActive);
  const assignedCount = new Set(active.flatMap((team) => team.members.filter((member) => member.active).map((member) => member.id))).size;

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^#[0-9a-f]{6}$/i.test(color)) { setError("Enter a six-digit hex color."); return; }
    const form = new FormData(event.currentTarget);
    setError("");
    startTransition(async () => {
      try {
        const result = await manageTeam({
          operation: "create", name: String(form.get("name") ?? ""), description: String(form.get("description") ?? ""),
          color, icon,
          leaderId: Number(form.get("leaderId")),
        });
        if (result.error) { setError(result.error); return; }
        if (!result.success || !result.teamId) { setError("The team could not be created."); return; }
        setOpen(false);
        router.refresh();
        router.push(`/teams/${result.teamId}`);
      } catch {
        setError("Unable to create the team. Please try again.");
      }
    });
  }

  return <div className="teams-page">
    <header className="teams-header">
      <div><h1>Teams</h1><p>Bring people together at {workspace.current?.store.name ?? "your store"}.</p></div>
      {canCreate && <button className="button-primary" type="button" onClick={() => { setError(""); setOpen(true); }}><Plus size={17} /> Create team</button>}
    </header>
    <div className="directory-stats">
      {[
        { label: "Total teams", count: directory.teams.length, Icon: UsersRound },
        { label: "Active teams", count: active.length, Icon: Users },
        { label: "Employees on teams", count: assignedCount, Icon: CircleUserRound },
        { label: "Not on an active team", count: directory.unassigned.length, Icon: CircleUserRound },
      ].map(({ label, count, Icon }) => <div className="directory-stat" key={label}>
        <span className="directory-stat-icon"><Icon size={19} aria-hidden="true" /></span>
        <span><span className="directory-stat-label">{label}</span><strong>{count}</strong></span>
      </div>)}
    </div>
    <div className="teams-toolbar">
      <label className="directory-search"><Search size={17} aria-hidden="true" />
        <input aria-label="Search teams by name or leader" placeholder="Search teams or leaders" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <select aria-label="Filter teams by status" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="active">Active teams</option><option value="inactive">Inactive teams</option><option value="all">All teams</option>
      </select>
    </div>
    <p className="teams-result-count">{filtered.length} {filtered.length === 1 ? "team" : "teams"}</p>
    {filtered.length ? <div className="teams-grid">{filtered.map((team) => {
      const Icon = getTeamIcon(team.icon);
      return <Link className="teams-card" key={team.id} href={`/teams/${team.id}`}>
        <div className="teams-card-top"><span className="teams-icon" style={{ color: getTeamColor(team.color), backgroundColor: `${getTeamColor(team.color)}1a` }}><Icon size={22} aria-hidden="true" /></span>
          <span className={`directory-status directory-status-${team.isActive ? "active" : "inactive"}`}><span aria-hidden="true" />{team.isActive ? "Active" : "Inactive"}</span>
        </div>
        <h2>{team.name}</h2><p className="teams-description">{team.description || "No description yet."}</p>
        <div className="teams-card-meta"><span>Led by <strong>{team.leaderName}</strong></span><span><Users size={15} aria-hidden="true" /> {team.members.length} {team.members.length === 1 ? "member" : "members"}</span></div>
      </Link>;
    })}</div> : <div className="teams-empty"><UsersRound size={25} aria-hidden="true" /><strong>No teams found</strong><p>Try changing your search or filter{canCreate ? ", or create a team" : ""}.</p></div>}
    <section className="teams-unassigned">
      <div><h2>Employees without an active team</h2><p>Team membership does not change reporting relationships.</p></div>
      {directory.unassigned.length ? <ul>{directory.unassigned.map((employee) => <li key={employee.id}><span>{employee.name}</span><small>{employee.roleName}</small></li>)}</ul> : <p>All visible active employees belong to an active team.</p>}
    </section>
    {canCreate && <dialog className="directory-dialog directory-dialog-wide" ref={dialogRef} aria-labelledby="create-team-title"
      onCancel={(event) => { event.preventDefault(); if (!pending) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!pending) setOpen(false);
        }
      }}>
      <div className="directory-dialog-header"><h2 id="create-team-title">Create team</h2><button className="directory-icon-button" type="button" aria-label="Close dialog" disabled={pending} onClick={() => setOpen(false)}><X size={19} /></button></div>
      <form className="team-form" onSubmit={create}>
        <label>Team name<input name="name" required maxLength={100} /></label>
        <label>Description<textarea name="description" rows={3} maxLength={500} /></label>
        <label>Team leader<select name="leaderId" required defaultValue=""><option value="" disabled>Select a leader</option>{eligibleLeaders.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.roleName}</option>)}</select></label>
        <p>The leader will automatically be added to this team.</p>
        <TeamAppearancePicker icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} disabled={pending} />
        {error && <p className="teams-error" role="alert">{error}</p>}
        {!eligibleLeaders.length && <p className="teams-error">No eligible active leaders are available.</p>}
        <div className="directory-dialog-actions"><button type="button" className="button-outline" disabled={pending} onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="button-primary" disabled={pending || !eligibleLeaders.length}>{pending ? "Creating…" : "Create team"}</button></div>
      </form>
    </dialog>}
  </div>;
}
