"use client";

import { useState } from "react";
import { RoleBadge } from "@/components/role-badge";
import type { TeamPerson } from "@/lib/team-types";

export function TeamMemberPicker({ people, leaderId, leaderName, pending, error, onSubmit, onCancel }: {
  people: TeamPerson[]; leaderId: number; leaderName: string; pending: boolean; error: string | null;
  onSubmit: (ids: number[]) => void; onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const available = people.filter((person) => person.active && person.canManage);
  const filtered = available.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!role || String(person.roleId) === role));
  const recommended = filtered.filter((person) => person.leaderId === leaderId);
  const other = filtered.filter((person) => person.leaderId !== leaderId);
  const roles = [...new Map(available.filter((person) => person.roleId !== null).map((person) => [person.roleId, person.roleName])).entries()];
  function toggle(id: number) {
    setSelectionError("");
    setSelected((previous) => previous.includes(id) ? previous.filter((item) => item !== id)
      : previous.length < 100 ? [...previous, id] : previous);
  }
  function group(title: string, items: TeamPerson[], isRecommended: boolean) {
    if (!items.length) return null;
    return <section className="team-picker-group"><h3>{title}</h3>
      {isRecommended && <p>These employees report directly to {leaderName}.</p>}
      {isRecommended && <button className="team-text-button" type="button" disabled={pending}
        onClick={() => {
          const next = [...new Set([...selected, ...items.map((person) => person.id)])];
          if (next.length > 100) { setSelectionError("Select no more than 100 employees per change."); return; }
          setSelectionError(""); setSelected(next);
        }}>{query || role ? "Select all shown recommended" : "Select all recommended"}</button>}
      {items.map((person) => <label key={person.id} className={`team-picker-person${isRecommended ? " recommended" : ""}`}>
        <input type="checkbox" checked={selected.includes(person.id)}
          disabled={pending || (selected.length >= 100 && !selected.includes(person.id))}
          onChange={() => toggle(person.id)} />
        <span className="directory-avatar" aria-hidden="true">{initials(person.name)}</span>
        <span className="team-picker-name"><strong>{person.name}</strong><small>{person.leaderName ? `Reports to ${person.leaderName}` : "No direct leader"}
          {person.teamNames.length ? ` · Teams: ${person.teamNames.join(", ")}` : ""}</small></span>
        <RoleBadge name={person.roleName} />{isRecommended && <span className="team-direct-badge">Direct report</span>}
      </label>)}
    </section>;
  }
  return <div className="team-member-picker">
    <div className="team-picker-filters">
      <label className="directory-search"><input type="search" aria-label="Search available employees" placeholder="Search employees" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <select aria-label="Filter available employees by role" value={role} onChange={(event) => setRole(event.target.value)}>
        <option value="">All roles</option>{roles.map(([id, name]) => <option key={id} value={String(id)}>{name}</option>)}
      </select>
    </div>
    <div className="team-picker-list">{group("Recommended members", recommended, true)}{group("Other available employees", other, false)}
      {!filtered.length && <p className="team-muted">No eligible employees match.</p>}</div>
    <p className="team-muted">{selected.length} selected · Maximum 100 per change</p>
    {selectionError && <p className="team-error" role="alert">{selectionError}</p>}
    {error && <p className="team-error" role="alert">{error}</p>}
    <div className="directory-dialog-actions"><button type="button" className="button-outline" disabled={pending} onClick={onCancel}>Cancel</button>
      <button type="button" className="button-primary" disabled={pending || !selected.length} onClick={() => onSubmit(selected)}>Add {selected.length ? `${selected.length} ` : ""}members</button></div>
  </div>;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}
