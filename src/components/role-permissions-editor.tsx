"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { manageRole, saveRolePermissions } from "@/app/actions/roles";
import type { WorkspaceContext } from "@/lib/authorization";
import type { RoleCatalog } from "@/lib/role-management";
import { hasPermission } from "@/lib/permissions";
import { usePermissions } from "@/components/permission-context";
import { useConfirmation } from "@/components/confirmation-dialog";

export function RolePermissionsEditor({ catalog, workspace }: { catalog: RoleCatalog; workspace: WorkspaceContext }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(catalog.roles[0]?.id ?? 0);
  const role = catalog.roles.find((item) => item.id === selectedId);
  const [selected, setSelected] = useState<number[]>(role?.permissionIds ?? []);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [roleMode, setRoleMode] = useState<"create" | "edit" | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleRank, setRoleRank] = useState("");
  const [pending, startTransition] = useTransition();
  const { confirm, confirmationDialog } = useConfirmation();
  const current = workspace.current;
  const { displayPermissions } = usePermissions();
  const canManageTarget = Boolean(role && current?.role?.rank != null && role.rank != null &&
    role.rank < current.role.rank && workspace.user.is_global_admin &&
    !workspace.memberships.some((membership) => membership.role?.id === role.id));
  const canEdit = canManageTarget && hasPermission(displayPermissions, "roles.manage_permissions");
  const canCreateRole = workspace.user.is_global_admin && current?.role?.rank != null &&
    current.role.rank > 0 && hasPermission(displayPermissions, "roles.create");
  const canEditRole = canManageTarget && hasPermission(displayPermissions, "roles.edit");
  const canDeleteRole = canManageTarget && hasPermission(displayPermissions, "roles.delete");
  const original = role?.permissionIds ?? [];
  const dirty = selected.length !== original.length || selected.some((id) => !original.includes(id));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const groups = (() => {
    const result = new Map<string, typeof catalog.permissions>();
    for (const permission of catalog.permissions) {
      if (!`${permission.name} ${permission.key} ${permission.description ?? ""}`.toLowerCase().includes(query.toLowerCase())) continue;
      const items = result.get(permission.category) ?? [];
      items.push(permission);
      result.set(permission.category, items);
    }
    return [...result.entries()];
  })();
  function canAdd(key: string) {
    return hasPermission(displayPermissions, key);
  }
  async function chooseRole(id: number) {
    if (dirty && !await confirm({ title: "Discard unsaved changes?", description: "Your permission changes will be lost.", confirmLabel: "Discard changes", variant: "danger" })) return;
    setSelectedId(id);
    setSelected(catalog.roles.find((item) => item.id === id)?.permissionIds ?? []);
    setMessage("");
    setRoleMode(null);
  }
  function updateGroup(ids: number[], checked: boolean) {
    setSelected((previous) => checked ? [...new Set([...previous, ...ids])] : previous.filter((id) => !ids.includes(id)));
  }
  async function save() {
    if (!role || !canEdit || !dirty || !await confirm({
      title: "Save permission changes?", description: "These changes apply to this role in every store.", confirmLabel: "Save changes",
    })) return;
    setMessage("");
    startTransition(async () => {
      const result = await saveRolePermissions({ roleId: role.id, permissionIds: selected });
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    });
  }
  async function changeRole(operation: "create" | "edit" | "delete") {
    if (operation !== "create" && !role) return;
    if (operation === "delete" && dirty && !await confirm({
      title: "Discard unsaved changes?", description: "Your permission changes will be lost.", confirmLabel: "Discard changes", variant: "danger",
    })) return;
    if (operation === "delete" && !await confirm({
      title: "Delete role?", description: "This deletes the global role from every store.", confirmLabel: "Delete role", variant: "danger",
    })) return;
    if (operation !== "delete" && !/^\d+$/.test(roleRank)) {
      setMessage("Enter a non-negative whole-number rank.");
      return;
    }
    const change = operation === "create"
      ? { operation, name: roleName, rank: Number(roleRank) }
      : operation === "edit"
        ? { operation, roleId: role!.id, name: roleName, rank: Number(roleRank) }
        : { operation, roleId: role!.id };
    startTransition(async () => {
      const result = await manageRole(change);
      setMessage(result.error ?? result.success ?? "");
      if (result.success) {
        if (operation === "delete") {
          const next = catalog.roles.find((item) => item.id !== role?.id);
          setSelectedId(next?.id ?? 0);
          setSelected(next?.permissionIds ?? []);
        }
        setRoleMode(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-5">
      {confirmationDialog}
      <section className="section-card">
        <p>Changes apply globally across all stores. Only authorized global administrators can edit lower-ranked roles.</p>
        <label className="field-label">Role
          <select className="field-input" value={selectedId} onChange={(event) => chooseRole(Number(event.target.value))} disabled={pending || !catalog.roles.length}>
            {catalog.roles.map((item) => <option key={item.id} value={item.id}>{item.name ?? "Unnamed role"} · {item.employeeCount} employees · {item.permissionIds.length} permissions</option>)}
          </select>
        </label>
        {!canEdit && <p>Permission assignments for this role are read-only for your account.</p>}
        <div className="flex flex-wrap gap-3">
          {canCreateRole && <button className="button-outline" type="button" disabled={pending} onClick={() => { setRoleMode("create"); setRoleName(""); setRoleRank(""); }}>Create role</button>}
          {canEditRole && <button className="button-outline" type="button" disabled={pending} onClick={() => { setRoleMode("edit"); setRoleName(role?.name ?? ""); setRoleRank(String(role?.rank ?? "")); }}>Edit role</button>}
          {canDeleteRole && <button className="button-outline" type="button" disabled={pending} onClick={() => changeRole("delete")}>Delete role</button>}
        </div>
        {roleMode && <div className="space-y-3">
          <label className="field-label">Role name<input className="field-input" maxLength={80} value={roleName} onChange={(event) => setRoleName(event.target.value)} /></label>
          <label className="field-label">Role rank<input className="field-input" type="number" min="0" step="1" value={roleRank} onChange={(event) => setRoleRank(event.target.value)} /></label>
          <div className="flex gap-3">
            <button className="button-primary" type="button" disabled={pending} onClick={() => changeRole(roleMode)}>Save role</button>
            <button className="button-outline" type="button" disabled={pending} onClick={() => setRoleMode(null)}>Cancel</button>
          </div>
        </div>}
        {message && <p aria-live="polite">{message}</p>}
      </section>
      {role && <section className="section-card space-y-4">
        <label className="field-label">Search permissions
          <input className="field-input" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {groups.map(([category, items]) => {
          const categoryItems = catalog.permissions.filter((permission) => permission.category === category);
          const editableIds = categoryItems.filter((permission) => selected.includes(permission.id) || canAdd(permission.key)).map((permission) => permission.id);
          return (
            <fieldset key={category} className="space-y-2">
              <legend className="font-semibold">{category}</legend>
              {canEdit && <div className="flex gap-3">
                <button type="button" disabled={pending} onClick={() => updateGroup(categoryItems.filter((item) => canAdd(item.key)).map((item) => item.id), true)}>Select all</button>
                <button type="button" disabled={pending} onClick={() => updateGroup(editableIds, false)}>Deselect all</button>
              </div>}
              {items.map((permission) => (
                <label key={permission.id} className="flex items-start gap-3">
                  <input type="checkbox" checked={selected.includes(permission.id)}
                    disabled={!canEdit || pending || (!selected.includes(permission.id) && !canAdd(permission.key))}
                    onChange={(event) => updateGroup([permission.id], event.target.checked)} />
                  <span><strong>{permission.name}</strong> <small>({permission.key})</small><br />{permission.description}</span>
                </label>
              ))}
            </fieldset>
          );
        })}
        <p aria-live="polite">{dirty ? "Unsaved changes" : ""}</p>
        {canEdit && <div className="flex gap-3">
          <button className="button-primary" type="button" disabled={!dirty || pending} onClick={save}>Save changes</button>
          <button className="button-outline" type="button" disabled={!dirty || pending} onClick={() => { setSelected(original); setMessage(""); }}>Cancel</button>
        </div>}
      </section>}
    </div>
  );
}
