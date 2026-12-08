"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createElement, useState, useTransition } from "react";
import { manageTeam } from "@/app/actions/teams";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import { TeamAppearancePicker } from "@/components/team-appearance-picker";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import type { PermissionKey } from "@/lib/permission-keys";
import { hasPermission } from "@/lib/permissions";
import type { Team, TeamPerson } from "@/lib/team-types";

type Change =
  | { operation: "edit"; teamId: number; name: string; description: string; color: string | null; icon: string | null }
  | { operation: "deactivate" | "add_direct_reports"; teamId: number }
  | { operation: "assign_leader"; teamId: number; leaderId: number }
  | { operation: "add_members" | "remove_members"; teamId: number; userIds: number[] };

export function TeamProfile({ team, employees, actorId, storeId, storeName, permissions }: {
  team: Team; employees: TeamPerson[]; actorId: number; storeId: number;
  storeName: string; permissions: PermissionKey[];
}) {
  const router = useRouter();
  const { workspace, displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [color, setColor] = useState(team.color ?? "");
  const [icon, setIcon] = useState(team.icon);
  const [addIds, setAddIds] = useState<number[]>([]);
  const [removeIds, setRemoveIds] = useState<number[]>([]);
  const actualPermissions = workspace.current?.permissions ?? [];
  const sameWorkspace = workspace.current?.store.id === storeId && workspace.user.id === actorId;
  const can = (permission: PermissionKey) => sameWorkspace && !loading &&
    (team.isActive || (permission === "teams.assign_leader" && !team.leaderActive)) && team.canManage &&
    hasPermission(permissions, permission) && hasPermission(actualPermissions, permission) &&
    hasPermission(displayPermissions, permission);
  const members = new Set(team.members.map((member) => member.id));
  const candidates = employees.filter((person) => person.active && person.canManage && !members.has(person.id));
  const removable = team.members.filter((person) => person.canManage && person.id !== team.leaderId);
  const leaders = employees.filter((person) => person.active && (person.id === actorId || person.canManage));
  const validAddIds = addIds.filter((id) => candidates.some((person) => person.id === id));
  const validRemoveIds = removeIds.filter((id) => removable.some((person) => person.id === id));
  const colorValid = /^#[0-9a-f]{6}$/i.test(color);
  const colorUnchanged = color === (team.color ?? "");
  const date = new Date(team.createdAt);
  const dateLabel = Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

  async function submit(change: Change, confirmation?: ConfirmationOptions, onSuccess?: () => void) {
    if (pending || loading) return;
    if (confirmation && !await confirm(confirmation)) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await manageTeam(change);
        if (result.error) {
          setMessage({ text: result.error, error: true });
        } else if (result.success) {
          setMessage({ text: result.success, error: false });
          onSuccess?.();
          router.refresh();
        } else {
          setMessage({ text: "The team change could not be saved.", error: true });
        }
      } catch {
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }

  function toggle(id: number, selected: number[], setSelected: (ids: number[]) => void) {
    if (selected.includes(id)) setSelected(selected.filter((item) => item !== id));
    else if (selected.length < 100) setSelected([...selected, id]);
  }

  return <div className="team-profile">
    {confirmationDialog}
    <Link href="/teams" className="team-profile-back">← Back to teams</Link>
    <header className="team-profile-hero">
      <div className="team-profile-icon" style={{ backgroundColor: `color-mix(in srgb, ${getTeamColor(team.color)} 25%, var(--surface))` }}>{createElement(getTeamIcon(team.icon), { size: 28, "aria-hidden": true })}</div>
      <div><p className="team-profile-eyebrow">Team profile · {storeName}</p><h1>{team.name}</h1>
        <p>{team.description || "No description yet."}</p></div>
    </header>
    <div className="team-profile-grid">
      <section className="team-profile-card">
        <h2>Team details</h2>
        <dl className="team-profile-details">
          <div><dt>Leader</dt><dd>{team.leaderName || "Unavailable"}{!team.leaderActive && " (inactive or unavailable)"}</dd></div>
          <div><dt>Created</dt><dd>{dateLabel}</dd></div>
          <div><dt>Status</dt><dd><span className={`team-profile-status ${team.isActive ? "is-active" : ""}`}>{team.isActive ? "Active" : "Inactive"}</span></dd></div>
        </dl>
      </section>
      <section className="team-profile-card">
        <h2>Members <span className="team-profile-count">{team.members.length}</span></h2>
        <p className="team-profile-help">Team membership does not change reporting relationships.</p>
        {team.members.length ? <ul className="team-profile-people">{team.members.map((person) => <li key={person.id}>
          <span><strong>{person.name}</strong><small>{person.roleName}{person.id === team.leaderId ? " · Team leader" : ""}</small></span>
          {!person.active && <span className="team-profile-status">Inactive</span>}
        </li>)}</ul> : <p className="team-profile-help">No visible members.</p>}
      </section>
    </div>
    <section className="team-profile-card"><h2>Coming later</h2>
      <p className="team-profile-help">Team tasks, achievements, competitions, and points will appear here when available.</p>
    </section>
    {message && <p className={`team-profile-message${message.error ? " is-error" : ""}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
    {pending && <p className="team-profile-help" role="status">Saving team changes…</p>}
    {!team.isActive && <p className="team-profile-help">{team.leaderActive
      ? "This team is inactive and cannot be changed."
      : "This team is inactive. Assigning a leader will not reactivate it."}</p>}
    {can("teams.edit") && <section className="team-profile-card">
      <h2>Edit team</h2>
      <form className="team-profile-form" onSubmit={(event) => {
        event.preventDefault();
        if (!colorValid && !colorUnchanged) return;
        const form = new FormData(event.currentTarget);
        void submit({ operation: "edit", teamId: team.id, name: String(form.get("name") ?? "").trim(),
          description: String(form.get("description") ?? "").trim(),
          color: colorUnchanged ? team.color : color, icon });
      }}>
        <label>Name<input name="name" required maxLength={100} defaultValue={team.name} disabled={pending} /></label>
        <label>Description<textarea name="description" maxLength={500} defaultValue={team.description ?? ""} disabled={pending} /></label>
        <TeamAppearancePicker icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} disabled={pending} />
        <p className="team-profile-help" id="team-color-help">New colors must use a six-digit hex value, such as #6366F1. Existing values are preserved unless changed.</p>
        {!colorValid && !colorUnchanged && <p className="team-profile-message is-error" role="alert">Enter a six-digit hex color.</p>}
        <button className="button-primary" type="submit" disabled={pending || (!colorValid && !colorUnchanged)}>Save team</button>
      </form>
    </section>}
    {can("teams.assign_leader") && <section className="team-profile-card">
      <h2>Assign leader</h2><p className="team-profile-help">Choose yourself or an active employee in your management scope. The leader is automatically added as a member.</p>
      <form className="team-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const leaderId = Number(new FormData(event.currentTarget).get("leaderId"));
        if (!leaders.some((person) => person.id === leaderId)) return;
        void submit({ operation: "assign_leader", teamId: team.id, leaderId },
          { title: "Assign team leader?", description: "The selected leader will be added to the team. Reporting relationships will not change.", confirmLabel: "Assign leader" });
      }}>
        <label>New leader<select name="leaderId" required defaultValue="" disabled={pending || !leaders.length}>
          <option value="">Select a leader</option>{leaders.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.roleName}</option>)}
        </select></label>
        {!leaders.length && <p className="team-profile-help">No eligible leaders are available.</p>}
        <button className="button-primary" disabled={pending || !leaders.length}>Assign leader</button>
      </form>
    </section>}
    {can("teams.manage_members") && <section className="team-profile-card">
      <h2>Manage members</h2><p className="team-profile-help">Select up to 100 people at a time. Only employees in your management scope can be changed.</p>
      <form className="team-profile-form" onSubmit={(event) => {
        event.preventDefault();
        if (!validAddIds.length || validAddIds.length > 100) return;
        void submit({ operation: "add_members", teamId: team.id, userIds: validAddIds }, undefined, () => setAddIds([]));
      }}>
        <h3>Add members</h3>
        {candidates.length ? <fieldset className="team-profile-choices"><legend>Available active employees ({validAddIds.length}/100 selected)</legend>
          {candidates.map((person) => <label key={person.id}><input type="checkbox" checked={validAddIds.includes(person.id)}
            disabled={pending || (validAddIds.length >= 100 && !validAddIds.includes(person.id))}
            onChange={() => toggle(person.id, validAddIds, setAddIds)} /> {person.name} <span>· {person.roleName}</span></label>)}
        </fieldset> : <p className="team-profile-help">No eligible employees to add.</p>}
        <button className="button-primary" disabled={pending || !validAddIds.length}>Add selected members</button>
      </form>
      <form className="team-profile-form" onSubmit={(event) => {
        event.preventDefault();
        if (!validRemoveIds.length || validRemoveIds.length > 100) return;
        void submit({ operation: "remove_members", teamId: team.id, userIds: validRemoveIds },
          { title: "Remove selected members?", description: `Remove ${validRemoveIds.length} selected ${validRemoveIds.length === 1 ? "person" : "people"} from this team? Their reporting relationships will not change.`, confirmLabel: "Remove members", variant: "danger" }, () => setRemoveIds([]));
      }}>
        <h3>Remove members</h3>
        <p className="team-profile-help">Only employees in your management scope can be removed. The team leader cannot be removed.</p>
        {removable.length ? <fieldset className="team-profile-choices"><legend>Eligible members ({validRemoveIds.length}/100 selected)</legend>
          {removable.map((person) => <label key={person.id}><input type="checkbox" checked={validRemoveIds.includes(person.id)}
            disabled={pending || (validRemoveIds.length >= 100 && !validRemoveIds.includes(person.id))}
            onChange={() => toggle(person.id, validRemoveIds, setRemoveIds)} /> {person.name} <span>· {person.roleName}{!person.active && " · Inactive"}</span></label>)}
        </fieldset> : <p className="team-profile-help">No eligible members to remove.</p>}
        <button className="button-outline" disabled={pending || !validRemoveIds.length}>Remove selected members</button>
      </form>
      <div className="team-profile-form"><h3>Add direct reports</h3><p className="team-profile-help">Add the team leader&apos;s eligible direct reports without changing who they report to.</p>
        <button className="button-outline" type="button" disabled={pending} onClick={() => void submit({ operation: "add_direct_reports", teamId: team.id },
          { title: "Add direct reports?", description: "The team leader's eligible direct reports will be added to this team. Reporting relationships will not change.", confirmLabel: "Add direct reports" })}>Add direct reports</button>
      </div>
    </section>}
    {can("teams.deactivate") && <section className="team-profile-card">
      <h2>Deactivate team</h2><p className="team-profile-help">Deactivate this team when it is no longer needed.</p>
      <button className="button-outline team-profile-danger" type="button" disabled={pending} onClick={() => void submit({ operation: "deactivate", teamId: team.id },
        { title: "Deactivate team?", description: `Deactivate ${team.name}? This team will no longer be active.`, confirmLabel: "Deactivate team", variant: "danger" })}>Deactivate team</button>
    </section>}
  </div>;
}
