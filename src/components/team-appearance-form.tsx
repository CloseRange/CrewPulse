"use client";

import { createElement, useState, type FormEvent } from "react";
import { TeamAppearancePicker } from "@/components/team-appearance-picker";
import { getTeamColor, getTeamIcon, teamColors } from "@/lib/team-appearance";
import type { Team, TeamPerson } from "@/lib/team-types";

export type TeamDetails = { name: string; description: string; color: string | null; icon: string | null; leaderId: number | null };

export function TeamAppearanceForm({ team, leaders, pending, error, onSubmit, onCancel }: {
  team?: Team; leaders: TeamPerson[]; pending: boolean; error: string | null;
  onSubmit: (details: TeamDetails) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  const [color, setColor] = useState(team ? team.color ?? "" : teamColors[0]);
  const [icon, setIcon] = useState<string | null>(team ? team.icon : "users");
  const [leaderId, setLeaderId] = useState("");
  const colorValid = /^#[0-9a-f]{6}$/i.test(color);
  const colorUnchanged = Boolean(team) && color === (team?.color ?? "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!colorValid && !colorUnchanged) return;
    onSubmit({ name: name.trim(), description: description.trim(), color: colorUnchanged ? team?.color ?? null : color,
      icon, leaderId: team ? null : Number(leaderId) });
  }
  return <form className="team-editor" onSubmit={submit}>
    <div className="team-editor-preview">
      <span className="team-editor-icon" style={{ color: getTeamColor(color), backgroundColor: `${getTeamColor(color)}1a` }}>
        {createElement(getTeamIcon(icon), { size: 28, "aria-hidden": true })}
      </span>
      <strong>{name.trim() || "Team name"}</strong>
      {description.trim() && <p>{description}</p>}
      <small>Live preview</small>
    </div>
    <div className="team-editor-controls">
      <label>Name<input name="name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} disabled={pending} /></label>
      <label>Description<textarea name="description" rows={2} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} disabled={pending} /></label>
      {!team && <label>Team leader<select required value={leaderId} onChange={(event) => setLeaderId(event.target.value)} disabled={pending}>
        <option value="">Select a leader</option>{leaders.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.roleName}</option>)}
      </select></label>}
      <TeamAppearancePicker icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} disabled={pending} />
      {!colorValid && !colorUnchanged && <p className="team-error" role="alert">Enter a six-digit hex color.</p>}
      {error && <p className="team-error" role="alert">{error}</p>}
      <div className="directory-dialog-actions"><button type="button" className="button-outline" disabled={pending} onClick={onCancel}>Cancel</button>
        <button type="submit" className="button-primary" disabled={pending || (!colorValid && !colorUnchanged) || (!team && !leaders.length)}>{pending ? "Saving…" : team ? "Save changes" : "Create team"}</button></div>
    </div>
  </form>;
}
