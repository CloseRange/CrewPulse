"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { manageEmployee } from "@/app/actions/employees";
import type { WorkspaceContext } from "@/lib/authorization";
import type { Employee, EmployeeDirectory } from "@/lib/employees";
import { hasPermission } from "@/lib/permissions";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";

type StoreMembership = { id: number; name: string; active: boolean };

const managementAnchors = new Set([
  "edit-account", "change-role", "change-leader", "reset-pin", "store-access", "deactivate-account",
]);

function ManagementContainer({ children }: { children: ReactNode }) {
  const [mobile, setMobile] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!mobile) return;
    let frame = 0;
    function openAnchor() {
      const id = window.location.hash.slice(1);
      if (!managementAnchors.has(id)) return;
      const dialog = dialogRef.current;
      const target = document.getElementById(id);
      if (!dialog || !target || !dialog.contains(target)) return;
      if (!dialog.open) dialog.showModal();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (!dialog.open || !target.isConnected) return;
          target.scrollIntoView({ block: "start" });
          const focusTarget = target.matches("button, input, select, textarea")
            ? target : target.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)");
          focusTarget?.focus({ preventScroll: true });
        });
      });
    }
    openAnchor();
    window.addEventListener("hashchange", openAnchor);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", openAnchor);
    };
  }, [mobile]);

  if (!mobile) return <div className="employee-profile-management-inline">{children}</div>;
  return <>
    <button ref={openButtonRef} type="button" className="button-primary employee-profile-manage-button"
      onClick={() => {
        dialogRef.current?.showModal();
        requestAnimationFrame(() => { if (dialogRef.current?.open) headingRef.current?.focus(); });
      }}>Manage employee</button>
    <dialog ref={dialogRef} className="employee-profile-management-dialog" aria-labelledby="employee-management-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dialogRef.current?.close();
        }
      }}
      onClose={() => { if (!dialogRef.current?.open) openButtonRef.current?.focus(); }}>
      <header className="employee-profile-dialog-header">
        <h2 id="employee-management-title" ref={headingRef} tabIndex={-1} autoFocus>Manage employee</h2>
        <button type="button" className="button-outline" onClick={() => dialogRef.current?.close()}>Close</button>
      </header>
      <div className="employee-profile-dialog-content">{children}</div>
    </dialog>
  </>;
}

export function EmployeeManagement({ employee, directory, workspace, memberships }: {
  employee: Employee; directory: EmployeeDirectory; workspace: WorkspaceContext; memberships: StoreMembership[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, confirmationDialog } = useConfirmation();
  const [message, setMessage] = useState("");
  const permissions = workspace.current?.permissions ?? [];
  const can = (key: string) => employee.canManage && hasPermission(permissions, key);
  const canChangeAccount = employee.canManage && employee.membershipActive &&
    (employee.primary || workspace.user.is_global_admin);
  const leaders = directory.employees.filter((item) => item.id !== employee.id &&
    item.membershipActive && (item.status === null || item.status === 1));
  async function submit(input: unknown, confirmation?: ConfirmationOptions, form?: HTMLFormElement) {
    if (confirmation && !await confirm(confirmation)) return;
    setMessage("");
    startTransition(async () => {
      try {
        const result = await manageEmployee(input);
        setMessage(result.error ?? result.success ?? "");
        if (result.success) {
          form?.reset();
          router.refresh();
        }
      } catch (error) {
        console.error("Unable to submit employee change:", error);
        setMessage("Unable to reach the server. Try again.");
      }
    });
  }
  const accountStatus = ({ 0: "Inactive", 1: "Active", 2: "Suspended", 3: "Terminated" } as Record<number, string>)[employee.status ?? -1] ?? "Unknown";
  return <div className="employee-profile-content">
    {confirmationDialog}
    <div className="employee-profile-grid">
      <section className="employee-profile-card">
        <p className="employee-profile-eyebrow">Selected store</p>
        <h2>Store details</h2>
        <p className="employee-profile-description">Role and reporting details for {workspace.current?.store.name ?? "the selected store"}.</p>
        <dl className="employee-profile-details-list">
          <div><dt>Role</dt><dd>{employee.roleName}</dd></div>
          <div><dt>Direct leader</dt><dd>{employee.leaderName ?? "None"}</dd></div>
          {employee.canViewManagement && <>
            <div><dt>Store access</dt><dd><span className={`employee-profile-status ${employee.membershipActive ? "is-active" : "is-inactive"}`}>{employee.membershipActive ? "Active" : "Inactive"}</span></dd></div>
            <div><dt>Applause Points</dt><dd>{employee.applausePoints ?? "Not available"}</dd></div>
            <div><dt>Primary store</dt><dd>{employee.primary ? "Yes" : "No"}</dd></div>
          </>}
        </dl>
      </section>
      <section className="employee-profile-card">
        <p className="employee-profile-eyebrow">Shared across stores</p>
        <h2>Account details</h2>
        {employee.canViewManagement ? <>
          <p className="employee-profile-description">These details belong to the employee&apos;s shared account.</p>
          <dl className="employee-profile-details-list">
            <div><dt>Username</dt><dd>{employee.username ?? "Not set"}</dd></div>
            <div><dt>Account status</dt><dd><span className={`employee-profile-status ${employee.status === 1 ? "is-active" : "is-inactive"}`}>{accountStatus}</span></dd></div>
            <div><dt>Hire date</dt><dd>{employee.hireDate?.slice(0, 10) ?? "Not set"}</dd></div>
            <div><dt>Crew Credits</dt><dd>{employee.crewCredits ?? "Not available"}</dd></div>
          </dl>
        </> : <p className="employee-profile-description">Additional account information is available only within your management visibility.</p>}
      </section>
    </div>
    <section className="employee-profile-card">
      <p className="employee-profile-eyebrow">Access</p>
      <h2>Store memberships</h2>
      <p className="employee-profile-description">Only stores you are authorized to view are shown.</p>
      {memberships.length ? <ul className="employee-profile-memberships">{memberships.map((member) => <li key={member.id}><span>{member.name}{member.id === workspace.current?.store.id && <small>Selected store</small>}</span><span className={`employee-profile-status ${member.active ? "is-active" : "is-inactive"}`}>{member.active ? "Active" : "Inactive"}</span></li>)}</ul> : <p className="employee-profile-description">No visible store memberships.</p>}
    </section>
    {employee.canManage && <ManagementContainer>
      {(canChangeAccount && can("employees.edit") && employee.canViewManagement || employee.membershipActive && can("employees.assign_role")) && <section className="employee-profile-card">
      <p className="employee-profile-eyebrow">Employee details</p>
      <h2>Edit employee</h2>
      <p className="employee-profile-description">Save shared account details and the selected-store role separately.</p>
      {canChangeAccount && can("employees.edit") && employee.canViewManagement && <form id="edit-account" className="employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        submit({ operation: "edit", targetId: employee.id, firstName: form.get("firstName"), lastName: form.get("lastName"), hireDate: form.get("hireDate") });
      }}>
        <h3>Edit account details</h3>
        <p className="employee-profile-description">Shared across stores.</p>
        <div className="employee-profile-fields">
          <label className="field-label">First name<input name="firstName" className="field-input" required maxLength={100} defaultValue={employee.firstName ?? ""} /></label>
          <label className="field-label">Last name<input name="lastName" className="field-input" required maxLength={100} defaultValue={employee.lastName ?? ""} /></label>
          <label className="field-label">Hire date<input name="hireDate" type="date" className="field-input" defaultValue={employee.hireDate?.slice(0, 10) ?? ""} /></label>
        </div>
        <button className="button-primary" disabled={pending} type="submit">Save account details</button>
      </form>}
      {employee.membershipActive && can("employees.assign_role") && <form id="change-role" className="employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        submit({ operation: "role", targetId: employee.id, roleId: Number(form.get("roleId")) },
          { title: "Change role?", description: "This changes the employee's role in the selected store.", confirmLabel: "Change role" });
      }}>
        <h3>Change role</h3>
        <p className="employee-profile-description">For {workspace.current?.store.name ?? "the selected store"} only. Current role: {employee.roleName}.</p>
        <label className="field-label employee-profile-single-field">New role<select name="roleId" className="field-input" required defaultValue="">
          <option value="" disabled>Select role</option>{directory.assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select></label>
        {!directory.assignableRoles.length && <p className="employee-profile-description">No roles are available to assign.</p>}
        <button className="button-outline" disabled={pending || !directory.assignableRoles.length} type="submit">Change role</button>
      </form>}
      </section>}
      <section className="employee-profile-card">
      <p className="employee-profile-eyebrow">Shared across stores</p>
      <h2>Manage account</h2>
      <p className="employee-profile-description">Account changes apply to every store.</p>
      {!canChangeAccount && <p className="employee-profile-notice">Account-wide changes require an active employee membership in this store and either primary-store or global administrator authority.</p>}
      {canChangeAccount && can("employees.change_username") && <form className="employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        const form = new FormData(element);
        submit({ operation: "username", targetId: employee.id, username: form.get("username") },
          { title: "Change username?", description: "This changes the employee's username for every store.", confirmLabel: "Change username" }, element);
      }}>
        <h3>Change username</h3>
        <label className="field-label employee-profile-single-field">New username<input name="username" className="field-input" required maxLength={200} autoComplete="off" /></label>
        <button className="button-outline" disabled={pending} type="submit">Change username</button>
      </form>}
      {canChangeAccount && can("employees.reset_pin") && <form id="reset-pin" className="employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        const form = new FormData(element);
        submit({ operation: "pin", targetId: employee.id, pin: form.get("pin") },
          { title: "Reset PIN?", description: "This resets the employee's PIN for every store.", confirmLabel: "Reset PIN" }, element);
      }}>
        <h3>Reset PIN</h3>
        <label className="field-label employee-profile-single-field">New PIN<input name="pin" type="password" className="field-input" required maxLength={200} autoComplete="new-password" /></label>
        <button className="button-outline" disabled={pending} type="submit">Reset PIN</button>
      </form>}
      {canChangeAccount && employee.status === 1 && can("employees.deactivate") &&
        <div className="employee-profile-form"><h3>Deactivate account</h3><p className="employee-profile-description">Disable sign-in and access to all stores.</p>
          <button id="deactivate-account" type="button" className="button-outline employee-profile-danger" disabled={pending} onClick={() => submit(
            { operation: "deactivate_account", targetId: employee.id },
            { title: "Deactivate account?", description: "This disables sign-in and access to all stores. Active direct reports in every store must be reassigned first.", confirmLabel: "Deactivate account", variant: "danger" },
          )}>Deactivate account</button></div>}
      {canChangeAccount && employee.status === 0 && can("employees.reactivate") &&
        <div className="employee-profile-form"><h3>Reactivate account</h3><p className="employee-profile-description">Restore access to active store memberships.</p>
          <button type="button" className="button-outline" disabled={pending} onClick={() => submit(
            { operation: "reactivate_account", targetId: employee.id },
            { title: "Reactivate account?", description: "Active store memberships will become accessible again.", confirmLabel: "Reactivate account" },
          )}>Reactivate account</button></div>}
      </section>
      <section className="employee-profile-card">
      <p className="employee-profile-eyebrow">Selected store</p>
      <h2>Manage store access</h2>
      <p className="employee-profile-description">These changes apply only to {workspace.current?.store.name ?? "the selected store"}.</p>
      {can("employees.assign_leader") && <form id="change-leader" className="employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        submit({ operation: "leader", targetId: employee.id, leaderId: form.get("leaderId") ? Number(form.get("leaderId")) : null },
          { title: "Change direct leader?", description: "This changes the employee's direct leader in the selected store.", confirmLabel: "Assign leader" });
      }}>
        <h3>Change direct leader</h3>
        <label className="field-label employee-profile-single-field">Direct leader<select name="leaderId" className="field-input" defaultValue={employee.leaderId ?? ""}>
          <option value="">No direct leader</option>{leaders.map((leader) => <option key={leader.id} value={leader.id}>{leader.name}</option>)}
        </select></label>
        <button className="button-outline" disabled={pending} type="submit">Assign leader</button>
      </form>}
      {(employee.membershipActive && can("employees.deactivate") || !employee.membershipActive && can("employees.reactivate")) && <div className="employee-profile-form">
        <h3>Store access</h3>
        <p className="employee-profile-description">Control access to this store without changing the shared account.</p>
        {employee.membershipActive && can("employees.deactivate") &&
          <button id="store-access" type="button" className="button-outline employee-profile-danger" disabled={pending} onClick={() => submit(
            { operation: "deactivate_membership", targetId: employee.id },
            { title: "Deactivate store access?", description: "This removes access to this store. Active direct reports must be reassigned first.", confirmLabel: "Deactivate access", variant: "danger" },
          )}>Deactivate store access</button>}
        {!employee.membershipActive && can("employees.reactivate") &&
          <button id="store-access" type="button" className="button-outline" disabled={pending} onClick={() => submit(
            { operation: "reactivate_membership", targetId: employee.id },
            { title: "Reactivate store access?", description: "The account must also be active to sign in.", confirmLabel: "Reactivate access" },
          )}>Reactivate store access</button>}
      </div>}
      </section>
      <div className="employee-profile-feedback" role="status" aria-live="polite">{pending ? "Saving employee changes…" : message}</div>
    </ManagementContainer>}
    <div className="employee-profile-summary">
      {["Achievements", "Certifications", "Tasks", "Shift history"].map((section) => <section key={section} className="employee-profile-card">
        <h2>{section}</h2><p className="employee-profile-description">Not connected yet.</p>
      </section>)}
    </div>
  </div>;
}
