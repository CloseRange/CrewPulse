"use client";

import Link from "next/link";
import { createElement, useEffect, useState, useTransition } from "react";
import { CalendarDays, Coins, MoreHorizontal, Star, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { manageEmployee } from "@/app/actions/employees";
import { manageStore } from "@/app/actions/stores";
import { manageTeam } from "@/app/actions/teams";
import { useConfirmation, type ConfirmationOptions } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import { RoleBadge } from "@/components/role-badge";
import { TeamDialog } from "@/components/team-dialog";
import { ProfileTrainingView } from "@/components/profile-training";
import type { WorkspaceContext } from "@/lib/authorization";
import type { Employee, EmployeeDirectory, EmployeeMembership } from "@/lib/employees";
import type { ProfileTraining } from "@/lib/profile-training";
import { hasPermission } from "@/lib/permissions";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";

type ProfileTeam = {
  id: number; name: string; icon: string | null; color: string | null; isActive: boolean;
  leaderId: number; canManage: boolean; member: boolean;
};
type Dialog = "edit" | "role" | "leader" | "username" | "pin" | "store" | "account" | "teams" | "transfer" | null;
type Tab = "overview" | "stores" | "account" | "training";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function Avatar({ name }: { name: string }) {
  return <span className="employee-profile-person-avatar" aria-hidden="true">{initials(name)}</span>;
}

export function EmployeeManagement({ employee, directory, workspace, memberships, teams, training = null, transferOptions = null }: {
  employee: Employee; directory: EmployeeDirectory; workspace: WorkspaceContext;
  memberships: EmployeeMembership[]; teams: ProfileTeam[] | null; training?: ProfileTraining | null;
  transferOptions?: { stores: { id: number; name: string | null; number: string | null }[]; roles: { id: number; name: string }[] } | null;
}) {
  const router = useRouter();
  const { workspace: liveWorkspace, displayPermissions, loading } = usePermissions();
  const [pending, startTransition] = useTransition();
  const { confirm, confirmationDialog } = useConfirmation();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [dialog, setDialog] = useState<Dialog>(null);
  const current = workspace.current;
  const sameWorkspace = !loading && liveWorkspace.user.id === workspace.user.id &&
    liveWorkspace.current?.store.id === current?.store.id;
  const allowed = (key: string) => sameWorkspace && hasPermission(current?.permissions ?? [], key) &&
    hasPermission(liveWorkspace.current?.permissions ?? [], key) && hasPermission(displayPermissions, key);
  const can = (key: string) => employee.canManage && allowed(key);
  const shared = employee.canManage && employee.membershipActive && (employee.primary || workspace.user.is_global_admin);
  const canEdit = shared && employee.canViewManagement && can("employees.edit");
  const canRole = employee.membershipActive && can("employees.assign_role");
  const canLeader = can("employees.assign_leader");
  const canUsername = shared && can("employees.change_username");
  const canPin = shared && can("employees.reset_pin");
  const canStore = employee.membershipActive ? can("employees.deactivate") : can("employees.reactivate");
  const canTransfer = employee.isActive && can("stores.manage_memberships") && transferOptions !== null;
  const canAccount = shared && (employee.status === 1 ? can("employees.deactivate")
    : employee.status === 0 && can("employees.reactivate"));
  const canTeams = Boolean(teams?.some((team) => team.isActive && team.canManage)) && allowed("teams.view") && allowed("teams.manage_members") &&
    (employee.canManage || employee.id === workspace.user.id);
  const canViewTeams = Boolean(teams) && allowed("teams.view");
  const leaders = directory.employees.filter((item) => item.id !== employee.id &&
    item.membershipActive && (item.status === null || item.status === 1));
  const leader = directory.employees.find((item) => item.id === employee.leaderId);
  const reports = directory.employees.filter((item) => item.leaderId === employee.id &&
    item.membershipActive && (item.status === null || item.status === 1));
  const visibleTeams = teams?.filter((team) => team.member) ?? [];
  const status = ({ 0: "Deactivated", 1: "Active", 2: "Suspended", 3: "Terminated" } as Record<number, string>)[employee.status ?? -1] ?? "Unavailable";

  useEffect(() => {
    function openTraining() { if (training && window.location.hash === "#training") setTab("training"); }
    openTraining();
    window.addEventListener("hashchange", openTraining);
    return () => window.removeEventListener("hashchange", openTraining);
  }, [training]);
  useEffect(() => {
    function openAnchor() {
      const anchors: Record<string, Dialog> = {
        "edit-account": canEdit ? "edit" : canRole ? "role" : null,
        "change-role": canRole ? "role" : null, "change-leader": canLeader ? "leader" : null,
        "reset-pin": canPin ? "pin" : null, "store-access": canStore ? "store" : null,
        "deactivate-account": canAccount ? "account" : null,
      };
      const next = anchors[window.location.hash.slice(1)];
      if (next) setDialog(next);
    }
    openAnchor();
    window.addEventListener("hashchange", openAnchor);
    return () => window.removeEventListener("hashchange", openAnchor);
  }, [canEdit, canRole, canLeader, canPin, canStore, canAccount]);

  async function submit(input: unknown, confirmation?: ConfirmationOptions, teamChange = false) {
    if (pending || !sameWorkspace) return;
    if (confirmation && !await confirm(confirmation)) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = teamChange ? await manageTeam(input) : await manageEmployee(input);
        if (result.error || !result.success) {
          setMessage({ text: result.error ?? "The change could not be saved.", error: true });
          return;
        }
        setDialog(null);
        setMessage({ text: result.success, error: false });
        router.refresh();
      } catch (error) {
        console.error("Unable to submit profile change:", error);
        setMessage({ text: "Unable to reach the server. Try again.", error: true });
      }
    });
  }
  function open(next: Dialog) { setMessage(null); setDialog(next); }
  function statusChange(account: boolean) {
    const active = account ? employee.status === 1 : employee.membershipActive;
    const operation = account ? (active ? "deactivate_account" : "reactivate_account")
      : (active ? "deactivate_membership" : "reactivate_membership");
    void submit({ operation, targetId: employee.id }, {
      title: `${active ? "Deactivate" : "Reactivate"} ${account ? "account" : "store access"}?`,
      description: account
        ? active ? "This disables sign-in and access to every store. Active direct reports and team leadership must be reassigned first."
          : "Active store memberships will become accessible again."
        : active ? "This removes access only to the selected store. Active direct reports and team leadership must be reassigned first."
          : "This restores access only to the selected store. The shared account must also be active.",
      confirmLabel: active ? "Deactivate" : "Reactivate", variant: active ? "danger" : "default",
    });
  }
  if (!sameWorkspace) return <p role="status">Loading profile for the selected store…</p>;

  return <div className="employee-profile">
    {confirmationDialog}
    {allowed("employees.view") && <Link className="employee-profile-back" href="/employees">← Back to employees</Link>}
    <header className="employee-profile-hero">
      <div className="employee-profile-banner" aria-hidden="true" />
      <div className="employee-profile-hero-content">
        <div className="employee-profile-avatar" aria-hidden="true">{initials(employee.name)}</div>
        <div className="employee-profile-identity">
          <h1>{employee.name}</h1>
          <div className="employee-profile-tags"><RoleBadge name={employee.roleName} />
            {employee.canViewManagement && <span className={`employee-profile-status ${employee.status === 1 ? "is-active" : "is-inactive"}`}>Account: {status}</span>}
            <span className={`employee-profile-status ${employee.membershipActive ? "is-active" : "is-inactive"}`}>Store access: {employee.membershipActive ? "Active" : "Inactive"}</span>
          </div>
          <p>{current?.store.name ?? "Selected store"}{employee.hireDate && <> · <CalendarDays size={14} /> Hired {employee.hireDate.slice(0, 10)}</>}</p>
        </div>
        <div className="employee-profile-hero-actions">
          {(canEdit || canRole || canLeader || canUsername || canStore) && <button className="button-primary" type="button" onClick={() => open("edit")}>Edit profile</button>}
          {(canRole || canLeader || canTeams || canUsername || canPin || canStore || canAccount || canTransfer) && <details className="employee-profile-menu">
            <summary aria-label="Employee management actions"><MoreHorizontal size={20} /></summary><div>
              {canRole && <button type="button" onClick={() => open("role")}>Change role</button>}
              {canLeader && <button type="button" onClick={() => open("leader")}>Change direct leader</button>}
              {canTeams && <button type="button" onClick={() => open("teams")}>Manage teams</button>}
              {canTransfer && <button type="button" onClick={() => open("transfer")}>Transfer to another store</button>}
              {canUsername && <button type="button" onClick={() => open("username")}>Change username</button>}
              {canPin && <button type="button" onClick={() => open("pin")}>Reset PIN</button>}
              {(canStore || canAccount) && <hr />}
              {canStore && <button type="button" className={employee.membershipActive ? "employee-profile-danger" : ""} onClick={() => open("store")}>{employee.membershipActive ? "Deactivate" : "Reactivate"} store access</button>}
              {canAccount && <button type="button" className={employee.status === 1 ? "employee-profile-danger" : ""} onClick={() => open("account")}>{employee.status === 1 ? "Deactivate" : "Reactivate"} account</button>}
            </div>
          </details>}
        </div>
      </div>
    </header>
    <div className="employee-profile-currencies">
      <div className="employee-profile-currency applause"><Star size={20} /><div><small>Monthly Applause Points</small><strong>{employee.applausePoints ?? "Unavailable"}</strong><span>Selected store balance</span></div></div>
      <div className="employee-profile-currency credits"><Coins size={20} /><div><small>Permanent Crew Credits</small><strong>{employee.crewCredits ?? "Unavailable"}</strong><span>Shared account balance</span></div></div>
    </div>
    {message && !dialog && <p className={message.error ? "employee-profile-error" : "employee-profile-notice"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    <nav className="employee-profile-tabs" aria-label="Employee profile sections">
      <button type="button" aria-current={tab === "overview" ? "page" : undefined} onClick={() => setTab("overview")}>Overview</button>
      <button type="button" aria-current={tab === "stores" ? "page" : undefined} onClick={() => setTab("stores")}>Store memberships</button>
      {training && (employee.id === workspace.user.id || can("training.manage")) && <button type="button" aria-current={tab === "training" ? "page" : undefined} onClick={() => setTab("training")}>Training</button>}
      {employee.canViewManagement && <button type="button" aria-current={tab === "account" ? "page" : undefined} onClick={() => setTab("account")}>Account</button>}
    </nav>
    {tab === "training" && training && (employee.id === workspace.user.id || can("training.manage")) &&
      <ProfileTrainingView data={training} userId={employee.id} canManage={training.canManage && can("training.manage")} />}
    {tab === "overview" && <div className="employee-profile-columns">
      <div className="employee-profile-column">
        <section className="employee-profile-card">
          <div className="employee-profile-section-heading"><div><h2>Current position</h2><p>{current?.store.name ?? "Selected store"}</p></div>
            {canRole && <button type="button" className="employee-profile-text-button" onClick={() => open("role")}>Change role</button>}</div>
          <dl className="employee-profile-details"><div><dt>Role</dt><dd><RoleBadge name={employee.roleName} /></dd></div>
            <div><dt>Store access</dt><dd>{employee.membershipActive ? "Active" : "Inactive"}</dd></div>
            {employee.hireDate && <div><dt>Hire date</dt><dd>{employee.hireDate.slice(0, 10)}</dd></div>}
            {employee.canViewManagement && <div><dt>Primary store</dt><dd>{employee.primary ? "Yes" : "No"}</dd></div>}</dl>
        </section>
        <section className="employee-profile-card">
          <div className="employee-profile-section-heading"><div><h2>Reporting</h2><p>Direct leader in this store</p></div>
            {canLeader && <button type="button" className="employee-profile-text-button" onClick={() => open("leader")}>Change leader</button>}</div>
          {employee.leaderName ? <div className="employee-profile-person"><Avatar name={employee.leaderName} /><div>
            {leader && allowed("employees.view") ? <Link href={`/employees/${leader.id}`}>{employee.leaderName}</Link> : <strong>{employee.leaderName}</strong>}
            {leader && <div><RoleBadge name={leader.roleName} /></div>}</div></div> : <p className="employee-profile-unassigned">Unassigned</p>}
        </section>
        {reports.length > 0 && allowed("employees.view") && <section className="employee-profile-card">
          <div className="employee-profile-section-heading"><div><h2>Direct reports <span>({reports.length})</span></h2><p>Active reports in this store</p></div><Users size={18} /></div>
          <ul className="employee-profile-list">{reports.map((report) => <li key={report.id}><Link className="employee-profile-person" href={`/employees/${report.id}`}><Avatar name={report.name} /><strong>{report.name}</strong></Link><RoleBadge name={report.roleName} /></li>)}</ul>
        </section>}
      </div>
      <div className="employee-profile-column">
        {canViewTeams && <section className="employee-profile-card">
          <div className="employee-profile-section-heading"><div><h2>Teams</h2><p>Memberships in this store</p></div>
            {canTeams && <button type="button" className="employee-profile-text-button" onClick={() => open("teams")}>Manage teams</button>}</div>
          {visibleTeams.length ? <ul className="employee-profile-team-list">{visibleTeams.map((team) => <li key={team.id}>
            <Link href={`/teams/${team.id}`}><span className="employee-profile-team-icon" style={{ color: getTeamColor(team.color), backgroundColor: `${getTeamColor(team.color)}1a` }}>{createElement(getTeamIcon(team.icon), { size: 18, "aria-hidden": true })}</span>
              <span><strong>{team.name}</strong><small>{team.leaderId === employee.id ? "Team leader" : "Member"}{!team.isActive ? " · Inactive" : ""}</small></span></Link>
          </li>)}</ul> : <p className="employee-profile-muted">No team memberships in this store.</p>}
        </section>}
        <section className="employee-profile-card"><h2>Recognition</h2><p className="employee-profile-muted">Applause is a monthly store balance. Crew Credits are shared across stores.</p>
          <dl className="employee-profile-recognition"><div><dt>Applause</dt><dd>{employee.applausePoints ?? "Unavailable"}</dd></div><div><dt>Crew Credits</dt><dd>{employee.crewCredits ?? "Unavailable"}</dd></div></dl>
        </section>
        {employee.isActive && <section className="employee-profile-card"><div className="employee-profile-section-heading">
          <div><h2>Training login</h2><p>Shared with employees at the same store.</p></div>
          <Link className="employee-profile-text-button" href={`/settings/training-logins#employee-${employee.id}`}>View login</Link>
        </div></section>}
      </div>
    </div>}
    {tab === "stores" && <section className="employee-profile-card"><div className="employee-profile-section-heading"><div><h2>Store memberships</h2><p>Only stores you are authorized to view are shown.</p></div></div>
      {memberships.length ? <ul className="employee-profile-stores">{memberships.map((member) => <li key={member.id}>
        <div className="employee-profile-store-heading"><div><strong>{member.name}</strong>{member.number && <span> #{member.number}</span>}{member.primary && <span className="employee-profile-primary">Primary store</span>}</div>
          <span className={`employee-profile-status ${member.active ? "is-active" : "is-inactive"}`}>{member.active ? "Active" : "Inactive"}</span></div>
        <dl className="employee-profile-details"><div><dt>Role</dt><dd><RoleBadge name={member.roleName} /></dd></div><div><dt>Direct leader</dt><dd>{member.leaderName ?? "Unassigned"}</dd></div>
          <div><dt>Monthly Applause</dt><dd>{member.applausePoints ?? "Unavailable"}</dd></div></dl>
        {member.id === current?.store.id && canStore && <button type="button" className="employee-profile-text-button" onClick={() => open("store")}>Manage store access</button>}
      </li>)}</ul> : <p className="employee-profile-muted">No visible store memberships.</p>}
      <p className="employee-profile-muted">Store access is separate from the shared account. Switch stores to manage another membership.</p>
    </section>}
    {tab === "account" && employee.canViewManagement && <section className="employee-profile-card">
      <div className="employee-profile-section-heading"><div><h2>Shared account</h2><p>These details apply across stores.</p></div>
        {canEdit && <button type="button" className="employee-profile-text-button" onClick={() => open("edit")}>Edit details</button>}</div>
      <dl className="employee-profile-details"><div><dt>Username</dt><dd className="employee-profile-username">{employee.username ?? "Not set"}</dd></div><div><dt>Account status</dt><dd>{status}</dd></div>
        <div><dt>Hire date</dt><dd>{employee.hireDate?.slice(0, 10) ?? "Not set"}</dd></div></dl>
      <div className="employee-profile-inline-actions">{canUsername && <button type="button" className="employee-profile-text-button" onClick={() => open("username")}>Change username</button>}
        {canPin && <button type="button" className="employee-profile-text-button" onClick={() => open("pin")}>Reset PIN</button>}</div>
    </section>}

    <TeamDialog open={dialog === "edit" && (canEdit || canRole || canLeader || canStore || canUsername)} title="Edit profile" wide onClose={() => !pending && setDialog(null)}>
      <div className="employee-profile-dialog-body">
        {canEdit && <form className="employee-profile-form" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget);
          void submit({ operation: "edit", targetId: employee.id, firstName: data.get("firstName"), lastName: data.get("lastName"), hireDate: data.get("hireDate") }); }}>
          <h3>Shared account information</h3><p>Changes apply across stores.</p>
          <div className="employee-profile-fields"><label className="field-label">First name<input className="field-input" name="firstName" required maxLength={100} defaultValue={employee.firstName ?? ""} /></label>
            <label className="field-label">Last name<input className="field-input" name="lastName" required maxLength={100} defaultValue={employee.lastName ?? ""} /></label>
            <label className="field-label">Hire date<input className="field-input" name="hireDate" type="date" defaultValue={employee.hireDate?.slice(0, 10) ?? ""} /></label></div>
          <button className="button-primary" disabled={pending}>Save account details</button>
        </form>}
        {canUsername && <div><p>{employee.canViewManagement ? `Username: ${employee.username ?? "Not set"}` : "Username is shared across stores."}</p>
          <button className="employee-profile-text-button" type="button" onClick={() => open("username")}>Change username</button></div>}
        {(canRole || canLeader || canStore) && <div className="employee-profile-edit-store"><h3>Selected store</h3><p>Store-specific changes are saved separately.</p>
          <dl className="employee-profile-details"><div><dt>Role</dt><dd><RoleBadge name={employee.roleName} /></dd></div>
            <div><dt>Direct leader</dt><dd>{employee.leaderName ?? "Unassigned"}</dd></div><div><dt>Membership status</dt><dd>{employee.membershipActive ? "Active" : "Inactive"}</dd></div></dl>
          <div className="employee-profile-inline-actions">{canRole && <button type="button" className="button-outline" onClick={() => open("role")}>Change role</button>}
            {canLeader && <button type="button" className="button-outline" onClick={() => open("leader")}>Change leader</button>}
            {canStore && <button type="button" className="button-outline" onClick={() => open("store")}>Manage store access</button>}</div></div>}
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}
      </div>
    </TeamDialog>
    <TeamDialog open={dialog === "role" && canRole} title="Change role" onClose={() => !pending && setDialog(null)}>
      <form className="employee-profile-dialog-body employee-profile-form" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget);
        void submit({ operation: "role", targetId: employee.id, roleId: Number(data.get("roleId")) }, { title: "Change role?", description: "This changes the role only in the selected store.", confirmLabel: "Change role" }); }}>
        <p>Current role: {employee.roleName}. Reporting relationships must remain valid.</p>
        <label className="field-label">New role<select className="field-input" name="roleId" required defaultValue=""><option value="" disabled>Select role</option>{directory.assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
        {!directory.assignableRoles.length && <p>No roles are available to assign.</p>}{message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}
        <button className="button-primary" disabled={pending || !directory.assignableRoles.length}>Change role</button>
      </form>
    </TeamDialog>
    <TeamDialog open={dialog === "leader" && canLeader} title="Change direct leader" onClose={() => !pending && setDialog(null)}>
      <form className="employee-profile-dialog-body employee-profile-form" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget);
        void submit({ operation: "leader", targetId: employee.id, leaderId: data.get("leaderId") ? Number(data.get("leaderId")) : null },
          { title: "Change direct leader?", description: "This changes reporting only in the selected store, not team membership.", confirmLabel: "Assign leader" }); }}>
        <label className="field-label">Direct leader<select className="field-input" name="leaderId" defaultValue={employee.leaderId ?? ""}><option value="">No direct leader</option>{leaders.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}<button className="button-primary" disabled={pending}>Assign leader</button>
      </form>
    </TeamDialog>
    <TeamDialog open={dialog === "username" && canUsername || dialog === "pin" && canPin} title={dialog === "pin" ? "Reset PIN" : "Change username"} onClose={() => !pending && setDialog(null)}>
      <form className="employee-profile-dialog-body employee-profile-form" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const pin = dialog === "pin";
        void submit(pin ? { operation: "pin", targetId: employee.id, pin: data.get("value") } : { operation: "username", targetId: employee.id, username: data.get("value") },
          { title: pin ? "Reset PIN?" : "Change username?", description: "This change applies to the shared account across every store.", confirmLabel: pin ? "Reset PIN" : "Change username" }); }}>
        <p>This changes the shared account across every store.</p><label className="field-label">{dialog === "pin" ? "New PIN" : "New username"}
          <input className="field-input" name="value" type={dialog === "pin" ? "password" : "text"} autoComplete={dialog === "pin" ? "new-password" : "off"} required maxLength={200} /></label>
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}<button className="button-primary" disabled={pending}>{dialog === "pin" ? "Reset PIN" : "Change username"}</button>
      </form>
    </TeamDialog>
    <TeamDialog open={dialog === "store" && canStore || dialog === "account" && canAccount} title={dialog === "store" ? "Manage store access" : "Manage account access"} onClose={() => !pending && setDialog(null)}>
      <div className="employee-profile-dialog-body"><p>{dialog === "store" ? `This affects ${current?.store.name ?? "the selected store"} only.` : "This affects sign-in and access to every store."}</p>
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}
        <button type="button" className="button-outline" disabled={pending} onClick={() => statusChange(dialog === "account")}>{dialog === "store" ? employee.membershipActive ? "Deactivate store access" : "Reactivate store access" : employee.status === 1 ? "Deactivate account" : "Reactivate account"}</button>
      </div>
    </TeamDialog>
    <TeamDialog open={dialog === "transfer" && canTransfer} title="Transfer employee" onClose={() => !pending && setDialog(null)}>
      <form className="employee-profile-dialog-body employee-profile-form" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void (async () => {
          if (!await confirm({ title: "Transfer employee?", description: "This removes access and team memberships in the current store. Store-specific points and historical records stay there. The destination leader will be unassigned.", confirmLabel: "Transfer" })) return;
          setMessage(null);
          startTransition(async () => {
            try {
              const result = await manageStore({ operation: "transfer", sourceId: current?.store.id, targetId: employee.id,
                destinationId: Number(data.get("destinationId")), roleId: Number(data.get("roleId")) });
              if (result.error || !result.success) { setMessage({ text: result.error ?? "Transfer failed.", error: true }); return; }
              router.push("/employees"); router.refresh();
            } catch (error) {
              console.error("Employee transfer failed:", error);
              setMessage({ text: "Unable to reach the server. Try again.", error: true });
            }
          });
        })();
      }}>
        <p>Move {employee.name} from {current?.store.name ?? "the selected store"}. Other store memberships remain unchanged.</p>
        <label className="field-label">Destination store<select className="field-input" name="destinationId" required defaultValue=""><option value="" disabled>Select store</option>
          {transferOptions?.stores.map((store) => <option key={store.id} value={store.id}>{store.name ?? "Store"}{store.number ? ` · #${store.number}` : ""}</option>)}</select></label>
        <label className="field-label">Destination role<select className="field-input" name="roleId" required defaultValue=""><option value="" disabled>Select role</option>
          {transferOptions?.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
        {(!transferOptions?.stores.length || !transferOptions.roles.length) && <p>A destination store and an assignable role are required.</p>}
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}
        <button className="button-primary" disabled={pending || !transferOptions?.stores.length || !transferOptions.roles.length}>{pending ? "Transferring…" : "Transfer employee"}</button>
      </form>
    </TeamDialog>
    <TeamDialog open={dialog === "teams" && canTeams} title="Manage team memberships" onClose={() => !pending && setDialog(null)}>
      <div className="employee-profile-dialog-body"><p>Team membership does not change reporting relationships.</p>
        <ul className="employee-profile-team-manage">{teams?.filter((team) => team.isActive && team.canManage).map((team) => <li key={team.id}><span>{team.name}</span>
          {team.member && team.leaderId === employee.id ? <small>Team leader</small> : <button type="button" className="employee-profile-text-button" disabled={pending || (!team.member && (!employee.membershipActive || (employee.status !== null && employee.status !== 1)))}
            onClick={() => void submit({ operation: team.member ? "remove_members" : "add_members", teamId: team.id, userIds: [employee.id] },
              { title: `${team.member ? "Remove from" : "Add to"} team?`, description: `${team.member ? "Remove" : "Add"} ${employee.name} ${team.member ? "from" : "to"} ${team.name}? Reporting relationships will not change.`, confirmLabel: team.member ? "Remove" : "Add", variant: team.member ? "danger" : "default" }, true)}>{team.member ? "Remove" : "Add"}</button>}</li>)}</ul>
        {!teams?.some((team) => team.isActive && team.canManage) && <p>No manageable active teams are available.</p>}
        {message?.error && <p className="employee-profile-error" role="alert">{message.text}</p>}
      </div>
    </TeamDialog>
  </div>;
}
