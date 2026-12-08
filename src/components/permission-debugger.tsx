"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { usePermissions } from "@/components/permission-context";
import { hasPermission } from "@/lib/permissions";

export function PermissionDebugger() {
  const { workspace, debugCatalog, previewRoleId, setPreviewRoleId } = usePermissions();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  if (!debugCatalog) return <p role="alert">Permission definitions are unavailable.</p>;

  const { user, current } = workspace;
  const granted = current?.permissions ?? [];
  const definitions = debugCatalog.permissions;
  const categories = [...new Set(definitions.map((permission) => permission.category))].sort();
  const filtered = definitions.filter((permission) =>
    (!category || permission.category === category) &&
    `${permission.name} ${permission.key} ${permission.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const grantedCount = definitions.filter((permission) => hasPermission(granted, permission.key)).length;
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || "Crew member";
  const leader = current?.leader;
  const leaderName = leader ? [leader.first_name, leader.last_name].filter(Boolean).join(" ") || "Unnamed leader" : "None";

  return (
    <div className="space-y-5">
      <section className="section-card space-y-3">
        <h2>Authenticated workspace</h2>
        <dl className="debug-details">
          <div><dt>User</dt><dd>{name} · ID {user.id}</dd></div>
          <div><dt>Account status</dt><dd>Active ({user.status})</dd></div>
          <div><dt>Active store</dt><dd>{current ? `${current.store.name ?? "Unnamed store"} · ID ${current.store.id}` : "None"}</dd></div>
          <div><dt>Current role</dt><dd>{current?.role ? `${current.role.name ?? "Unnamed role"} · ID ${current.role.id}` : "None"}</dd></div>
          <div><dt>Direct leader</dt><dd>{leader ? `${leaderName} · ID ${leader.id}` : leaderName}</dd></div>
          <div><dt>Store membership</dt><dd>{current ? "Active" : "No active membership"}</dd></div>
        </dl>
        <button className="button-outline" type="button" disabled={pending}
          onClick={() => startTransition(() => router.refresh())}>{pending ? "Refreshing…" : "Refresh permissions"}</button>
      </section>
      <section className="section-card space-y-3">
        <h2>Role preview</h2>
        <p>Simulates navigation and permission-controlled client UI only. Server pages and actions always use your actual permissions. Preview resets on a full reload.</p>
        <label className="field-label">Preview role
          <select className="field-input" value={previewRoleId ?? ""}
            onChange={(event) => setPreviewRoleId(event.target.value ? Number(event.target.value) : null)}>
            <option value="">Actual role</option>
            {debugCatalog.roles.map((role) => <option key={role.id} value={role.id}>{role.name ?? "Unnamed role"} · ID {role.id}</option>)}
          </select>
        </label>
      </section>
      <section className="section-card space-y-4">
        <h2>Actual permission definitions</h2>
        <p>{definitions.length} total · {grantedCount} granted · {definitions.length - grantedCount} denied</p>
        <div className="debug-filters">
          <label className="field-label">Search permissions
            <input className="field-input" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="field-label">Category
            <select className="field-input" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All categories</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <p>{filtered.length} shown. Unknown permission keys are denied until added to the application registry.</p>
        <ul className="debug-permission-list">
          {filtered.map((permission) => <li key={permission.id}>
            <div><strong>{permission.name}</strong> <small>({permission.key})</small>
              <p>{permission.category}{permission.description ? ` · ${permission.description}` : ""}</p></div>
            <span className={hasPermission(granted, permission.key) ? "debug-granted" : "debug-denied"}>
              {hasPermission(granted, permission.key) ? "Granted" : "Denied"}
            </span>
          </li>)}
        </ul>
        {!filtered.length && <p>No permissions match the filters.</p>}
      </section>
    </div>
  );
}
