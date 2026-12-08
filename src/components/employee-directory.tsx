"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, Filter, MoreHorizontal,
  Network, Plus, Search, ShieldCheck, UserRound, Users, X,
} from "lucide-react";
import { manageEmployee } from "@/app/actions/employees";
import { useConfirmation } from "@/components/confirmation-dialog";
import { usePermissions } from "@/components/permission-context";
import type { WorkspaceContext } from "@/lib/authorization";
import type { Employee, EmployeeDirectory } from "@/lib/employees";
import { hasPermission } from "@/lib/permissions";

const roleColors: Record<string, string> = {
  "team member": "crew", "crew": "crew", "team lead": "lead", "shift leader": "lead",
  "assistant manager": "manager", "general manager": "manager", "agm": "manager", "gm": "manager",
};

function EmployeeAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <span className="directory-avatar" aria-hidden="true">{initials || "?"}</span>;
}

function RoleBadge({ name }: { name: string }) {
  return <span className={`directory-role directory-role-${roleColors[name.trim().toLowerCase()] ?? "neutral"}`}>{name}</span>;
}

function accountStatus(employee: Employee) {
  if (!employee.canViewManagement) return "Active";
  return ({ 0: "Deactivated", 1: "Active", 2: "Suspended", 3: "Terminated" } as Record<number, string>)[employee.status ?? -1] ?? "Inactive";
}

function statusLabel(employee: Employee) {
  const account = accountStatus(employee);
  return account === "Active" && !employee.membershipActive ? "Inactive at store"
    : account === "Deactivated" ? "Deactivated account"
      : account === "Suspended" ? "Suspended account"
        : account === "Terminated" ? "Terminated account" : account;
}

function EmployeeStatus({ employee }: { employee: Employee }) {
  const label = statusLabel(employee);
  const tone = label === "Active" ? "active" : label === "Inactive at store" ? "warning" : "inactive";
  return <span className={`directory-status directory-status-${tone}`}><span aria-hidden="true" />{label}</span>;
}

function DirectoryDialog({ open, title, onClose, children, wide = false }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={`directory-dialog${wide ? " directory-dialog-wide" : ""}`}
    aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="directory-dialog-header">
      <h2 id={titleId}>{title}</h2>
      <button className="directory-icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
    </div>
    {children}
  </dialog>;
}

function EmployeeIdentity({ employee }: { employee: Employee }) {
  return <Link className="directory-identity" href={`/employees/${employee.id}`}>
    <EmployeeAvatar name={employee.name} />
    <span className="directory-identity-copy"><strong>{employee.name}</strong>
      {employee.username && <span title={employee.username}>@{employee.username}</span>}
    </span>
  </Link>;
}

function EmployeeTree({ employees, allEmployees, onActions }: { employees: Employee[]; allEmployees: Employee[]; onActions: (employee: Employee) => void }) {
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const ids = new Set(employees.map((employee) => employee.id));
  const childrenByLeader = new Map<number, Employee[]>();
  const reportCounts = new Map<number, number>();
  for (const employee of employees) {
    if (employee.leaderId !== null) {
      const children = childrenByLeader.get(employee.leaderId) ?? [];
      children.push(employee);
      childrenByLeader.set(employee.leaderId, children);
    }
  }
  for (const employee of allEmployees) {
    if (employee.leaderId !== null) reportCounts.set(employee.leaderId, (reportCounts.get(employee.leaderId) ?? 0) + 1);
  }
  const visited = new Set<number>();
  const renderNode = (employee: Employee): ReactNode => {
    if (visited.has(employee.id)) return null;
    visited.add(employee.id);
    const children = (childrenByLeader.get(employee.id) ?? []).filter((item) => !visited.has(item.id));
    const reportCount = reportCounts.get(employee.id) ?? 0;
    const childNodes = children.map(renderNode);
    const expanded = !collapsed.includes(employee.id);
    const label = employee.leaderId === null ? "Unassigned leader" : !ids.has(employee.leaderId) ? "Leader outside these results" : null;
    return <li key={employee.id}>
      <div className="directory-tree-node">
          {children.length ? <button className={`directory-icon-button directory-tree-toggle${expanded ? "" : " collapsed"}`}
            aria-label={`${expanded ? "Collapse" : "Expand"} reports for ${employee.name}`} aria-expanded={expanded} type="button"
            onClick={() => setCollapsed((previous) => expanded ? [...previous, employee.id] : previous.filter((id) => id !== employee.id))}>
            <ChevronDown size={16} /></button> : <span className="directory-tree-toggle" aria-hidden="true" />}
          <EmployeeIdentity employee={employee} />
          <span className="directory-tree-role"><RoleBadge name={employee.roleName} />
            <small>{reportCount} direct {reportCount === 1 ? "report" : "reports"}{label ? ` · ${label}` : ""}</small>
          </span>
          <button type="button" className="directory-icon-button" aria-label={`Actions for ${employee.name}`}
            onClick={() => onActions(employee)}><MoreHorizontal size={20} /></button>
      </div>
      {children.length > 0 && expanded && <ul>{childNodes}</ul>}
    </li>;
  };
  const roots = employees.filter((employee) => employee.leaderId === null || !ids.has(employee.leaderId));
  const rootNodes = roots.map(renderNode);
  const remaining = employees.filter((employee) => !visited.has(employee.id)).map(renderNode);
  return <ul className="directory-tree">{rootNodes}{remaining}</ul>;
}

export function EmployeeDirectoryView({ directory, workspace }: { directory: EmployeeDirectory; workspace: WorkspaceContext }) {
  const router = useRouter();
  const { displayPermissions } = usePermissions();
  const permissions = workspace.current?.permissions ?? [];
  const can = (key: string) => hasPermission(permissions, key) && hasPermission(displayPermissions, key);
  const canAssignLeader = can("employees.assign_leader");
  const canAssignRole = can("employees.assign_role");
  const canSelect = canAssignLeader || canAssignRole;
  const canCreate = can("employees.create") && canAssignRole && (canAssignLeader || can("employees.manage_all"));
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [leader, setLeader] = useState("");
  const [account, setAccount] = useState("");
  const [membership, setMembership] = useState("");
  const [view, setView] = useState<"directory" | "hierarchy">("directory");
  const [selected, setSelected] = useState<number[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [dialog, setDialog] = useState<"create" | "filters" | "leader" | "role" | "actions" | null>(null);
  const [actionEmployee, setActionEmployee] = useState<Employee | null>(null);
  const [bulkValue, setBulkValue] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState<"name" | "role" | "leader" | "status">("name");
  const [descending, setDescending] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const { confirm, confirmationDialog } = useConfirmation();
  const employees = directory.employees;
  const leaders = employees.filter((employee) => employee.membershipActive && (employee.status === null || employee.status === 1));
  const assignedLeaderIds = new Set(employees.flatMap((employee) => employee.leaderId === null ? [] : [employee.leaderId]));
  const filterLeaders = employees.filter((employee) => assignedLeaderIds.has(employee.id));
  const roles = [...new Map(employees.filter((employee) => employee.roleId !== null).map((employee) => [employee.roleId, employee.roleName])).entries()];
  const filtered = employees.filter((employee) =>
    `${employee.name} ${employee.username ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!role || String(employee.roleId) === role) &&
    (!leader || String(employee.leaderId ?? "") === leader) &&
    (!account || accountStatus(employee) === account) &&
    (!membership || String(employee.membershipActive) === membership));
  const sorted = [...filtered].sort((a, b) => {
    const value = (employee: Employee) => sort === "role" ? employee.roleName : sort === "leader" ? employee.leaderName ?? "" :
      sort === "status" ? statusLabel(employee) : employee.name;
    return (descending ? -1 : 1) * (value(a).localeCompare(value(b)) || a.name.localeCompare(b.name));
  });
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageEmployees = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selectedIds = selected.filter((id) => filtered.some((employee) => employee.id === id && employee.canManage && employee.membershipActive));
  const pageSelectable = pageEmployees.filter((employee) => employee.canManage && employee.membershipActive);
  const filtersActive = Boolean(query || role || leader || account || membership);
  const managementCount = employees.filter((employee) => employee.roleRank != null && employee.roleRank > 0).length;
  const crewCount = employees.filter((employee) => employee.roleRank === 0).length;
  const unknownRankCount = employees.filter((employee) => employee.roleRank == null || employee.roleRank < 0).length;

  function filterChanged(update: () => void) {
    update();
    setPage(1);
    setSelected([]);
  }
  function clearFilters() {
    setQuery(""); setRole(""); setLeader(""); setAccount(""); setMembership("");
    setPage(1); setSelected([]);
  }
  function toggleSort(next: typeof sort) {
    if (sort === next) setDescending(!descending);
    else { setSort(next); setDescending(false); }
    setPage(1);
  }
  function navigateTabs(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "directory" : event.key === "End" ? "hierarchy" : view === "directory" ? "hierarchy" : "directory";
    setView(next);
    document.getElementById(`${next}-tab`)?.focus();
  }
  function toggleSelected(id: number, checked: boolean) {
    setSelected((previous) => checked ? [...new Set([...previous, id])] : previous.filter((item) => item !== id));
  }
  async function submitBulk(operation: "leader" | "role") {
    if (!selectedIds.length || (operation === "role" && !bulkValue)) return;
    if (selectedIds.length > 100) {
      setDialog(null);
      setMessage("Select at most 100 employees per bulk action.");
      return;
    }
    const ids = [...selectedIds];
    const value = bulkValue;
    setDialog(null);
    if (!await confirm({
      title: operation === "leader" ? "Change direct leaders?" : "Change employee roles?",
      description: `This will update ${ids.length} ${ids.length === 1 ? "employee" : "employees"} in this store.`,
      confirmLabel: operation === "leader" ? "Assign leader" : "Change roles",
    })) return;
    setMessage("");
    startTransition(async () => {
      try {
        const result = await manageEmployee(operation === "leader"
          ? { operation: "bulk_leader", targetIds: ids, leaderId: value ? Number(value) : null }
          : { operation: "bulk_role", targetIds: ids, roleId: Number(value) });
        setMessage(result.error ?? result.success ?? "");
        if (result.success) { setSelected([]); setSelectionMode(false); router.refresh(); }
      } catch (error) {
        console.error("Unable to submit bulk employee changes:", error);
        setMessage("Unable to reach the server. Try again.");
      }
    });
  }
  function openActions(employee: Employee) { setActionEmployee(employee); setDialog("actions"); }
  function sortHeading(label: string, key: typeof sort) {
    return <button type="button" className="directory-sort" onClick={() => toggleSort(key)}
      aria-label={`Sort by ${label}${sort === key ? descending ? ", descending" : ", ascending" : ""}`}>
      {label}<ArrowDownUp size={13} aria-hidden="true" /></button>;
  }
  const actionCan = (key: string) => Boolean(actionEmployee?.canManage && can(key));
  const canChangeAccount = Boolean(actionEmployee?.canManage && actionEmployee.membershipActive &&
    (actionEmployee.primary || workspace.user.is_global_admin));
  const profileLink = actionEmployee ? `/employees/${actionEmployee.id}` : "";

  return <div className="directory-page">
    {confirmationDialog}
    <header className="directory-header">
      <div><p className="eyebrow">PEOPLE</p><h1>Employees</h1>
        <p>Manage your team at {workspace.current?.store.name ?? "your store"}.</p></div>
      {canCreate && <button className="button-primary" type="button" onClick={() => setDialog("create")}><Plus size={17} /> Add employee</button>}
    </header>
    <div className="directory-stats" aria-label="Employee summary">
      {[
        { label: "Total employees", value: employees.length, Icon: Users },
        { label: "Management", value: managementCount, Icon: ShieldCheck },
        { label: "Crew members", value: crewCount, Icon: UserRound },
        { label: "Direct reports", value: employees.filter((item) => item.leaderId === workspace.user.id).length, Icon: Network },
      ].map(({ label, value, Icon }) => <div className="directory-stat" key={label}
        title={label === "Management" || label === "Crew members" ? "Counts include employees with a known role rank." : undefined}>
        <span className="directory-stat-icon"><Icon size={18} aria-hidden="true" /></span>
        <span><span className="directory-stat-label">{label}</span><strong>{value}</strong></span>
      </div>)}
    </div>
    {unknownRankCount > 0 && <p className="directory-summary-note">{unknownRankCount} {unknownRankCount === 1 ? "employee has" : "employees have"} no classified role rank and {unknownRankCount === 1 ? "is" : "are"} excluded from management and crew counts.</p>}
    <section className="directory-panel">
      <div className="directory-tabs" role="tablist" aria-label="Employee views">
        <button type="button" role="tab" id="directory-tab" aria-selected={view === "directory"} aria-controls="employees-view"
          tabIndex={view === "directory" ? 0 : -1} onClick={() => setView("directory")}
          onKeyDown={navigateTabs}>Directory</button>
        <button type="button" role="tab" id="hierarchy-tab" aria-selected={view === "hierarchy"} aria-controls="employees-view"
          tabIndex={view === "hierarchy" ? 0 : -1} onClick={() => setView("hierarchy")}
          onKeyDown={navigateTabs}>Hierarchy</button>
      </div>
      <div className="directory-toolbar">
        <label className="directory-search"><Search size={17} aria-hidden="true" />
          <input aria-label="Search employees" placeholder="Search name or username" value={query} onChange={(event) => filterChanged(() => setQuery(event.target.value))} />
        </label>
        <select className="field-input directory-role-filter" aria-label="Filter by role" value={role}
          onChange={(event) => filterChanged(() => setRole(event.target.value))}>
          <option value="">All roles</option>{roles.map(([id, name]) => <option key={id} value={id ?? ""}>{name}</option>)}
        </select>
        <button className="button-outline directory-filter-button" type="button" onClick={() => setDialog("filters")}><Filter size={16} /> Filters{leader || account || membership ? " ·" : ""}</button>
        {filtersActive && <button type="button" className="directory-clear" onClick={clearFilters}>Clear filters</button>}
        {canSelect && view === "directory" && <button className="button-outline directory-selection-toggle" type="button"
          onClick={() => { setSelectionMode(!selectionMode); if (selectionMode) setSelected([]); }}>
          {selectionMode ? "Done selecting" : "Select employees"}
        </button>}
      </div>
      {selectedIds.length > 0 && <div className="directory-bulk" role="region" aria-label="Selected employees">
        <strong>{selectedIds.length} selected</strong>
        {canAssignLeader && <button type="button" disabled={pending} onClick={() => { setBulkValue(""); setDialog("leader"); }}>Assign leader</button>}
        {canAssignRole && <button type="button" disabled={pending || !directory.assignableRoles.length} onClick={() => { setBulkValue(""); setDialog("role"); }}>Change role</button>}
        <button type="button" onClick={() => setSelected([])}>Clear selection</button>
      </div>}
      {message && <p className="directory-message" role="status">{message}</p>}
      <div role="tabpanel" id="employees-view" aria-labelledby={`${view}-tab`}>
        {!filtered.length ? <div className="directory-empty"><Users size={24} /><h2>No employees found</h2><p>Try changing your search or filters.</p></div> :
          view === "hierarchy" ? <EmployeeTree employees={sorted} allEmployees={employees} onActions={openActions} /> :
            <>
              <div className="employee-table-wrap"><table className="employee-table directory-table">
                <thead><tr>
                  {canSelect && <th><label className="directory-checkbox"><input type="checkbox" aria-label="Select all manageable employees on this page"
                    checked={pageSelectable.length > 0 && pageSelectable.every((item) => selectedIds.includes(item.id))}
                    onChange={(event) => setSelected((previous) => event.target.checked
                      ? [...new Set([...previous, ...pageSelectable.map((item) => item.id)])]
                      : previous.filter((id) => !pageSelectable.some((item) => item.id === id)))} /></label></th>}
                  {(["name", "role", "leader", "status"] as const).map((key) => <th key={key}
                    aria-sort={sort === key ? descending ? "descending" : "ascending" : undefined}>
                    {sortHeading(({ name: "Employee", role: "Role", leader: "Reports to", status: "Status" })[key], key)}</th>)}<th>Actions</th>
                </tr></thead>
                <tbody>{pageEmployees.map((employee) => <tr key={employee.id}>
                  {canSelect && <td>{employee.canManage && employee.membershipActive && <label className="directory-checkbox"><input type="checkbox" aria-label={`Select ${employee.name}`}
                    checked={selectedIds.includes(employee.id)} onChange={(event) => toggleSelected(employee.id, event.target.checked)} /></label>}</td>}
                  <td><EmployeeIdentity employee={employee} /></td>
                  <td><RoleBadge name={employee.roleName} /></td>
                  <td>{employee.leaderName ?? <span className="directory-unassigned">Unassigned</span>}</td>
                  <td><EmployeeStatus employee={employee} /></td>
                  <td><button className="directory-icon-button" type="button" aria-label={`Actions for ${employee.name}`} onClick={() => openActions(employee)}><MoreHorizontal size={20} /></button></td>
                </tr>)}</tbody>
              </table></div>
              <div className="mobile-employee-list directory-mobile-list">{pageEmployees.map((employee) => <article className="directory-mobile-card" key={employee.id}>
                {selectionMode && employee.canManage && employee.membershipActive && <label className="directory-checkbox"><input type="checkbox" aria-label={`Select ${employee.name}`}
                  checked={selectedIds.includes(employee.id)} onChange={(event) => toggleSelected(employee.id, event.target.checked)} /></label>}
                <div className="directory-mobile-main"><EmployeeIdentity employee={employee} />
                  <div className="directory-mobile-meta"><RoleBadge name={employee.roleName} /><EmployeeStatus employee={employee} /></div>
                  <p>Reports to: {employee.leaderName ?? <span className="directory-unassigned">Unassigned</span>}</p>
                </div>
                <button className="directory-icon-button" type="button" aria-label={`Actions for ${employee.name}`} onClick={() => openActions(employee)}><MoreHorizontal size={20} /></button>
              </article>)}</div>
              <div className="directory-pagination">
                <span>{sorted.length ? (currentPage - 1) * pageSize + 1 : 0}–{Math.min(currentPage * pageSize, sorted.length)} of {sorted.length} employees</span>
                <label>Rows <select aria-label="Employees per page" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                  {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select></label>
                <span>Page {currentPage} of {pageCount}</span>
                <button className="directory-icon-button" aria-label="Previous page" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} /></button>
                <button className="directory-icon-button" aria-label="Next page" type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} /></button>
              </div>
            </>}
      </div>
    </section>
    <DirectoryDialog open={dialog === "filters"} title="Employee filters" onClose={() => setDialog(null)}>
      <div className="directory-dialog-fields">
        <label className="field-label directory-mobile-role">Role<select className="field-input" value={role} onChange={(event) => filterChanged(() => setRole(event.target.value))}>
          <option value="">All roles</option>{roles.map(([id, name]) => <option key={id} value={id ?? ""}>{name}</option>)}
        </select></label>
        <label className="field-label">Direct leader<select className="field-input" value={leader} onChange={(event) => filterChanged(() => setLeader(event.target.value))}>
          <option value="">All leaders</option>{filterLeaders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label className="field-label">Account status<select className="field-input" value={account} onChange={(event) => filterChanged(() => setAccount(event.target.value))}>
          <option value="">All account statuses</option>{["Active", "Deactivated", "Suspended", "Terminated", "Inactive"].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label className="field-label">Store membership<select className="field-input" value={membership} onChange={(event) => filterChanged(() => setMembership(event.target.value))}>
          <option value="">All memberships</option><option value="true">Active</option><option value="false">Inactive</option>
        </select></label>
        <div className="directory-dialog-actions"><button className="button-outline" type="button" onClick={clearFilters}>Clear filters</button>
          <button className="button-primary" type="button" onClick={() => setDialog(null)}>Done</button></div>
      </div>
    </DirectoryDialog>
    <DirectoryDialog open={dialog === "create"} title="Add employee" onClose={() => setDialog(null)} wide>
      {dialog === "create" && <CreateEmployee directory={directory} leaders={leaders} canAssignLeader={canAssignLeader} onCreated={() => {
        setDialog(null); setMessage("Employee created.");
      }} />}
    </DirectoryDialog>
    <DirectoryDialog open={dialog === "leader" || dialog === "role"} title={dialog === "role" ? "Change roles" : "Assign direct leader"} onClose={() => setDialog(null)}>
      <form className="directory-dialog-fields" onSubmit={(event) => { event.preventDefault(); void submitBulk(dialog === "role" ? "role" : "leader"); }}>
        <p>Update {selectedIds.length} selected {selectedIds.length === 1 ? "employee" : "employees"} in this store.</p>
        {dialog === "role" ? <label className="field-label">Role<select className="field-input" required value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
          <option value="">Select role</option>{directory.assignableRoles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label> : <label className="field-label">Direct leader<select className="field-input" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
          <option value="">No direct leader</option>{leaders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <div className="directory-dialog-actions"><button className="button-outline" type="button" onClick={() => setDialog(null)}>Cancel</button>
          <button className="button-primary" type="submit" disabled={pending}>Continue</button></div>
      </form>
    </DirectoryDialog>
    <DirectoryDialog open={dialog === "actions"} title={actionEmployee ? `${actionEmployee.name} actions` : "Employee actions"} onClose={() => setDialog(null)}>
      <div className="directory-action-list">
        <Link href={profileLink}>View profile</Link>
        {(canChangeAccount && actionEmployee?.canViewManagement && actionCan("employees.edit") || actionEmployee?.membershipActive && actionCan("employees.assign_role")) &&
          <Link href={`${profileLink}#${canChangeAccount && actionCan("employees.edit") && actionEmployee?.canViewManagement ? "edit-account" : "change-role"}`}>Edit employee</Link>}
        {actionEmployee?.membershipActive && actionCan("employees.assign_role") && <Link href={`${profileLink}#change-role`}>Change role</Link>}
        {actionCan("employees.assign_leader") && <Link href={`${profileLink}#change-leader`}>Change direct leader</Link>}
        {canChangeAccount && actionCan("employees.reset_pin") && <Link href={`${profileLink}#reset-pin`}>Reset PIN</Link>}
        {((actionEmployee?.membershipActive && actionCan("employees.deactivate")) ||
          (!actionEmployee?.membershipActive && actionCan("employees.reactivate"))) && <Link href={`${profileLink}#store-access`}>Manage store access</Link>}
        {((actionEmployee?.membershipActive && actionCan("employees.deactivate")) ||
          (!actionEmployee?.membershipActive && actionCan("employees.reactivate")) ||
          (canChangeAccount && actionEmployee?.status === 1 && actionCan("employees.deactivate"))) && <div className="directory-action-divider" />}
        {actionEmployee?.membershipActive && actionCan("employees.deactivate") && <Link className="directory-action-danger" href={`${profileLink}#store-access`}>Deactivate store membership</Link>}
        {!actionEmployee?.membershipActive && actionCan("employees.reactivate") && <Link href={`${profileLink}#store-access`}>Reactivate store membership</Link>}
        {canChangeAccount && actionEmployee?.status === 1 && actionCan("employees.deactivate") && <Link className="directory-action-danger" href={`${profileLink}#deactivate-account`}>Deactivate account</Link>}
      </div>
    </DirectoryDialog>
  </div>;
}

function CreateEmployee({ directory, leaders, canAssignLeader, onCreated }: {
  directory: EmployeeDirectory; leaders: Employee[]; canAssignLeader: boolean; onCreated: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setMessage("");
    startTransition(async () => {
      try {
        const result = await manageEmployee({
          operation: "create", firstName: form.get("firstName"), lastName: form.get("lastName"),
          username: form.get("username"), pin: form.get("pin"), hireDate: form.get("hireDate"),
          roleId: Number(form.get("roleId")), leaderId: form.get("leaderId") ? Number(form.get("leaderId")) : null,
        });
        setMessage(result.error ?? result.success ?? "");
        if (result.success) { onCreated(); router.refresh(); }
      } catch (error) {
        console.error("Unable to create employee:", error);
        setMessage("Unable to reach the server. Try again.");
      }
    });
  }
  return <form onSubmit={submit} className="directory-create-form">
    <label className="field-label">First name<input name="firstName" className="field-input" required maxLength={100} /></label>
    <label className="field-label">Last name<input name="lastName" className="field-input" required maxLength={100} /></label>
    <label className="field-label">Username<input name="username" className="field-input" required maxLength={200} autoComplete="off" /></label>
    <label className="field-label">Initial PIN<input name="pin" type="password" className="field-input" required maxLength={200} autoComplete="new-password" /></label>
    <label className="field-label">Hire date<input name="hireDate" type="date" className="field-input" /></label>
    <label className="field-label">Role<select name="roleId" className="field-input" required defaultValue="">
      <option value="" disabled>Select role</option>{directory.assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
    </select></label>
    {canAssignLeader && <label className="field-label">Direct leader<select name="leaderId" className="field-input" defaultValue="">
      <option value="">No direct leader</option>{leaders.map((leader) => <option key={leader.id} value={leader.id}>{leader.name}</option>)}
    </select></label>}
    {!directory.assignableRoles.length && <p>No roles can be assigned with your current permissions.</p>}
    <div className="directory-dialog-actions"><button className="button-primary" type="submit" disabled={pending || !directory.assignableRoles.length}>{pending ? "Creating…" : "Create employee"}</button></div>
    {message && <p role="alert">{message}</p>}
  </form>;
}
