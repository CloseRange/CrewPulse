"use client";

import { useState } from "react";
import { TeamDialog } from "@/components/team-dialog";
import type { ChecklistStep } from "@/lib/checklist-response";

export type { ChecklistStep } from "@/lib/checklist-response";

const emptyStep = (): ChecklistStep => ({ name: "", instructions: "", requiresPhoto: false,
  responseType: "checkbox", expectedAnswer: null, photoCondition: "never", explanationCondition: "never" });
const conditions = [
  ["never", "Never"], ["always", "Always"], ["yes", "When answered Yes"],
  ["no", "When answered No"], ["unexpected", "When answer differs from expected"],
] as const;

export function TaskChecklistEditor({ steps, onChange, installed = true }: {
  steps: ChecklistStep[]; onChange: (steps: ChecklistStep[]) => void; installed?: boolean;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<ChecklistStep>(emptyStep);
  const [error, setError] = useState("");
  function edit(index: number | "new") {
    setDraft(index === "new" ? emptyStep() : { ...steps[index] });
    setError("");
    setEditing(index);
  }
  function save() {
    if (!draft.name.trim()) { setError("Enter a step name."); return; }
    const step = { ...draft, name: draft.name.trim(), requiresPhoto: draft.photoCondition === "always" };
    if (editing === "new") onChange([...steps, step]);
    else if (editing !== null) onChange(steps.map((item, index) => index === editing ? step : item));
    setEditing(null);
  }
  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    const updated = [...steps];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    onChange(updated);
  }
  return <>
    <div className="assigned-checklist-builder">
      <div className="assigned-checklist-heading"><strong>Checklist (optional)</strong>
        {installed && <button className="button-outline" type="button" disabled={steps.length >= 50} onClick={() => edit("new")}>Add step</button>}</div>
      {!installed && <p className="assigned-notice">Install the task checklist migration to add steps.</p>}
      {steps.map((item, index) => <div className="assigned-checklist-row" key={index}>
        <span><strong>{index + 1}. {item.name}</strong><small>{item.responseType === "yes_no" ? "Yes / No"
          : item.responseType === "text" ? "Written response" : "Checkbox"}</small></span>
        <div><button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${item.name} up`}>↑</button>
          <button type="button" onClick={() => move(index, 1)} disabled={index === steps.length - 1} aria-label={`Move ${item.name} down`}>↓</button>
          <button type="button" onClick={() => edit(index)}>Edit</button>
          <button type="button" onClick={() => onChange(steps.filter((_, position) => position !== index))}>Remove</button></div>
      </div>)}
      <p className="assigned-notice">All steps are required. Task-level and step-level photo requirements are separate.</p>
    </div>
    <TeamDialog open={editing !== null} title={editing === "new" ? "Add checklist step" : "Edit checklist step"} onClose={() => setEditing(null)}>
      <div className="assigned-form">
        {error && <p className="assigned-error" role="alert">{error}</p>}
        <label>Step title or question<input maxLength={150} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Instructions (optional)<textarea maxLength={5000} value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} /></label>
        <label>Response type<select value={draft.responseType} onChange={(event) => {
          const responseType = event.target.value as ChecklistStep["responseType"];
          setDraft({ ...draft, responseType, expectedAnswer: null,
            photoCondition: draft.photoCondition === "always" ? "always" : "never",
            explanationCondition: draft.explanationCondition === "always" ? "always" : "never" });
        }}><option value="checkbox">Checkbox</option><option value="yes_no">Yes / No</option>
          <option value="text">Written response</option></select></label>
        {draft.responseType === "yes_no" && <label>Expected answer<select
          value={draft.expectedAnswer === null ? "informational" : String(draft.expectedAnswer)}
          onChange={(event) => setDraft({ ...draft, expectedAnswer: event.target.value === "informational" ? null : event.target.value === "true",
            photoCondition: event.target.value === "informational" && draft.photoCondition === "unexpected" ? "never" : draft.photoCondition,
            explanationCondition: event.target.value === "informational" && draft.explanationCondition === "unexpected" ? "never" : draft.explanationCondition })}>
          <option value="informational">Informational only</option><option value="true">Yes</option><option value="false">No</option>
        </select></label>}
        {(["photoCondition", "explanationCondition"] as const).map((field) => <label key={field}>
          {field === "photoCondition" ? "Photo evidence" : "Written explanation"}
          <select value={draft[field]} onChange={(event) => setDraft({ ...draft, [field]: event.target.value as ChecklistStep[typeof field] })}>
            {conditions.filter(([value]) => value === "never" || value === "always" ||
              (draft.responseType === "yes_no" && (value !== "unexpected" || draft.expectedAnswer !== null)))
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>)}
        <div className="directory-dialog-actions"><button type="button" className="button-outline" onClick={() => setEditing(null)}>Cancel</button>
          <button type="button" className="button-primary" onClick={save}>Save step</button></div>
      </div>
    </TeamDialog>
  </>;
}
