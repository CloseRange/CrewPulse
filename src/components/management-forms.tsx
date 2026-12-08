"use client";

import { useActionState } from "react";
import { createInvitation, createOrganization, createTeam } from "@/app/actions/management";
import { acceptInvitation, type FormState } from "@/app/actions/auth";

function FormFeedback({ state }: { state: FormState }) {
  if (state.error) return <p aria-live="polite" className="text-sm text-[var(--error)]">{state.error}</p>;
  if (state.success) return <p aria-live="polite" className="text-sm text-[var(--success)]">{state.success}</p>;
  return null;
}

export function CreateOrganizationForm() {
  const [state, action, pending] = useActionState(createOrganization, {});
  return (
    <form action={action} className="management-form">
      <label className="field-label">Organization name<input className="field-input" maxLength={100} minLength={2} name="name" required /></label>
      <label className="field-label">First store name<input className="field-input" maxLength={100} minLength={2} name="firstStoreName" required /></label>
      <FormFeedback state={state} />
      <button className="button-primary" disabled={pending} type="submit">{pending ? "Creating…" : "Create organization"}</button>
    </form>
  );
}

export function CreateTeamForm({ storeId }: { storeId: string }) {
  const [state, action, pending] = useActionState(createTeam, {});
  return (
    <form action={action} className="team-create-form">
      <input name="storeId" type="hidden" value={storeId} />
      <label className="field-label">Team name<input className="field-input" maxLength={80} minLength={2} name="name" required /></label>
      <label className="field-label">Description <span className="optional-label">Optional</span><input className="field-input" maxLength={500} name="description" /></label>
      <label className="field-label">Team color<input className="color-input" defaultValue="#6366F1" name="color" type="color" /></label>
      <FormFeedback state={state} />
      <button className="button-primary" disabled={pending} type="submit">{pending ? "Creating…" : "Create team"}</button>
    </form>
  );
}

export function InviteEmployeeForm({
  storeId,
  roles,
  supervisors,
}: {
  storeId: string;
  roles: { id: string; name: string }[];
  supervisors: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createInvitation, {});

  return (
    <form action={action} className="management-form invite-form">
      <input name="storeId" type="hidden" value={storeId} />
      <label className="field-label">Employee email<input autoComplete="email" className="field-input" name="email" required type="email" /></label>
      <label className="field-label">Store role
        <select className="field-input" defaultValue="" name="roleId" required>
          <option disabled value="">Choose a role</option>
          {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </label>
      <label className="field-label">Reports to <span className="optional-label">Optional</span>
        <select className="field-input" defaultValue="" name="supervisorId">
          <option value="">No direct supervisor</option>
          {supervisors.map((supervisor) => <option key={supervisor.id} value={supervisor.id}>{supervisor.name}</option>)}
        </select>
      </label>
      <FormFeedback state={state} />
      {state.inviteUrl && (
        <label className="field-label invite-link-label">
          One-time invitation link
          <input className="field-input" onFocus={(event) => event.currentTarget.select()} readOnly value={state.inviteUrl} />
        </label>
      )}
      <button className="button-primary" disabled={pending || roles.length === 0} type="submit">{pending ? "Creating…" : "Create invitation"}</button>
    </form>
  );
}

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptInvitation, {});
  return (
    <form action={action} className="management-form">
      <input name="token" type="hidden" value={token} />
      <label className="field-label">Create a password<input autoComplete="new-password" className="field-input" minLength={8} name="password" required type="password" /></label>
      <label className="field-label">Confirm password<input autoComplete="new-password" className="field-input" minLength={8} name="confirmPassword" required type="password" /></label>
      {state.error && <p aria-live="polite" className="text-sm text-[var(--error)]">{state.error}</p>}
      <button className="button-primary" disabled={pending} type="submit">{pending ? "Accepting…" : "Accept invitation"}</button>
    </form>
  );
}
