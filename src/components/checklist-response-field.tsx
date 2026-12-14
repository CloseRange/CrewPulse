"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { isInspectionIssue, requiresChecklistEvidence } from "@/lib/checklist-inspection";
import { TaskPhotoInput } from "@/components/task-photo-input";
import type { AssignedTask } from "@/components/assigned-task-detail";

type Step = AssignedTask["checklist"][number];
type Response = boolean | string | null;

export function ChecklistResponseField({ step, disabled, save, onEditing }: {
  step: Step; disabled: boolean;
  save: (step: Step, response: Response, explanation: string, photo: File | null) => Promise<boolean>;
  onEditing?: (editing: boolean) => void;
}) {
  const [response, setResponse] = useState<Response>(step.response);
  const [explanation, setExplanation] = useState(step.explanation ?? "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const question = { answer: step.responseType === "yes_no" && typeof response === "boolean" ? response : null,
    expectedAnswer: step.expectedAnswer };
  const needsPhoto = response !== null && requiresChecklistEvidence(step.photoCondition, question);
  const needsExplanation = response !== null && requiresChecklistEvidence(step.explanationCondition, question);
  const changed = response !== step.response || explanation !== (step.explanation ?? "") || photo !== null;
  async function commit(value: Response, note = explanation, image = photo) {
    if (typeof value === "string" && !value.trim()) {
      if (step.response === null) { onEditing?.(false); return; }
      value = null;
    }
    if (value === step.response && step.hasPhoto && !image && value !== null) {
      setError("Choose a photo again to update this response.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (await save(step, value, note, image)) { setPhoto(null); onEditing?.(false); }
      else if (!image) { setResponse(step.response); setExplanation(step.explanation ?? ""); onEditing?.(false); }
    }
    finally { setSaving(false); }
  }
  function choose(value: boolean) {
    if (value === response) return;
    setResponse(value); onEditing?.(true);
    void commit(value, "", null);
  }
  return <div className="inspection-response">
    {step.responseType === "checkbox" && <label className="inspection-checkbox">
      <input type="checkbox" checked={response === true} disabled={disabled || saving}
        onChange={(event) => event.target.checked ? choose(true) : (setResponse(null), onEditing?.(true), void commit(null, "", null))} />
      <span><strong>{step.name}</strong>{step.instructions && <small>{step.instructions}</small>}</span></label>}
    {step.responseType === "yes_no" && <div className="inspection-choice" role="group" aria-label={`Answer ${step.name}`}>
      {[true, false].map((value) => <button key={String(value)} type="button" disabled={disabled || saving}
        data-result={step.expectedAnswer === null ? "neutral" : value === step.expectedAnswer ? "expected" : "unexpected"}
        aria-pressed={response === value} onClick={() => choose(value)}>{value ? <Check size={18} /> : <X size={18} />}{value ? "Yes" : "No"}</button>)}</div>}
    {step.responseType === "text" && <label>Response<textarea value={typeof response === "string" ? response : ""}
      maxLength={5000} disabled={disabled || saving} onChange={(event) => { setResponse(event.target.value); onEditing?.(true); }}
      onBlur={() => { if (response !== step.response) void commit(response, "", null); else onEditing?.(false); }} /></label>}
    {step.responseType === "yes_no" && isInspectionIssue(question) && <span className="inspection-issue">Inspection issue</span>}
    {needsPhoto && <TaskPhotoInput required photo={photo} disabled={disabled || saving}
      onChange={(value) => { setPhoto(value); onEditing?.(true); }} />}
    {needsExplanation && <label>Required explanation<textarea maxLength={5000} value={explanation} disabled={disabled || saving}
      onChange={(event) => { setExplanation(event.target.value); onEditing?.(true); }} /></label>}
    {error && <span className="assigned-error" role="alert">{error}</span>}
    {response !== null && !step.completedAt && (needsPhoto || needsExplanation) &&
      <small className="assigned-notice">Add the required evidence to complete this step.</small>}
    {step.responseType !== "checkbox" && step.response !== null && <button className="inspection-clear" type="button" disabled={disabled || saving}
      onClick={() => { setResponse(null); setExplanation(""); setPhoto(null); onEditing?.(true); void commit(null, "", null); }}>Clear response</button>}
    {response !== null && (changed || !step.completedAt) && (needsPhoto || needsExplanation) &&
      <button type="button" disabled={disabled || saving} onClick={() => void commit(response)}>Save response</button>}
  </div>;
}
