"use client";

import { createElement, useEffect, useId, useRef, useState } from "react";
import { getTeamColor, getTeamIcon, teamColors, teamIcons } from "@/lib/team-appearance";
import "./team-appearance-picker.css";

function iconLabel(name: string | null) {
  return name === null ? "Default" : name.replace(/-/g, " ");
}

export function TeamAppearancePicker({ icon, color, onIconChange, onColorChange, disabled = false, label = "Team appearance" }: {
  icon: string | null;
  color: string;
  onIconChange: (icon: string) => void;
  onColorChange: (color: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const radioGroup = useId();
  const colorGroup = useId();
  const choices = Object.entries(teamIcons).filter(([name]) => name.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <div className="team-appearance-picker">
    <div className="team-appearance-preview">
      <span className="team-appearance-preview-icon" style={{ color: getTeamColor(color), backgroundColor: `${getTeamColor(color)}1a` }}>
        {createElement(getTeamIcon(icon), { size: 24, "aria-hidden": true })}
      </span>
      <span><strong>{label}</strong><small>Selected icon: {iconLabel(icon)}</small></span>
      <button type="button" className="button-outline" disabled={disabled} onClick={() => setOpen(true)}>Change icon</button>
    </div>
    <dialog ref={dialogRef} className="directory-dialog team-icon-dialog" aria-label="Choose an icon"
      onCancel={(event) => { event.preventDefault(); setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}>
      <div className="directory-dialog-header"><h2>Choose an icon</h2><button type="button" className="button-outline" onClick={() => setOpen(false)}>Done</button></div>
      <fieldset disabled={disabled} className="team-appearance-fieldset">
      <label className="team-appearance-search">Search icons
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search icons" />
      </label>
      {choices.length ? <div className="team-appearance-grid">{choices.map(([name, ChoiceIcon]) =>
        <label key={name} title={iconLabel(name)} className="team-appearance-option">
          <input type="radio" name={radioGroup} checked={icon === name} onChange={() => { onIconChange(name); setOpen(false); }} aria-label={iconLabel(name)} />
          <span><ChoiceIcon size={21} aria-hidden="true" /></span>
        </label>)}</div> : <p className="team-appearance-help">No icons match your search.</p>}
      {icon !== null && !Object.hasOwn(teamIcons, icon) && <p className="team-appearance-help">Existing custom icon will be preserved unless you choose another.</p>}
      </fieldset>
    </dialog>
    <fieldset disabled={disabled} className="team-appearance-fieldset">
      <legend>Choose a color</legend>
      <div className="team-appearance-colors">{teamColors.map((preset) =>
        <label key={preset} className="team-appearance-swatch" title={preset}>
          <input type="radio" name={colorGroup} checked={color.toLowerCase() === preset.toLowerCase()}
            onChange={() => onColorChange(preset)} aria-label={`Color ${preset}`} />
          <span style={{ backgroundColor: preset }} />
        </label>)}
      </div>
      <div className="team-appearance-custom-color">
        <label>Custom color<input type="color" value={getTeamColor(color)} onChange={(event) => onColorChange(event.target.value)} /></label>
        <label>Hex color<input type="text" value={color} maxLength={7} onChange={(event) => onColorChange(event.target.value)} placeholder="#6366F1" /></label>
      </div>
    </fieldset>
  </div>;
}
