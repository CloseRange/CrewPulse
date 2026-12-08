"use client";

import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { selectStore } from "@/app/actions/workspace";
import type { WorkspaceContext } from "@/lib/authorization";
import type { PermissionCatalog } from "@/lib/role-management";
import { isPermissionKey } from "@/lib/permission-keys";
import { hasAllPermissions, hasAnyPermission, hasPermission, meetsRequirement, type PermissionRequirement } from "@/lib/permissions";

type PermissionContextValue = {
  workspace: WorkspaceContext;
  loading: boolean;
  error: string | null;
  switchStore: (storeId: number) => void;
  debugCatalog: PermissionCatalog | null;
  previewRoleId: number | null;
  setPreviewRoleId: (roleId: number | null) => void;
  displayPermissions: WorkspaceContext["memberships"][number]["permissions"];
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: readonly string[]) => boolean;
  hasAllPermissions: (permissions: readonly string[]) => boolean;
};

export const PermissionContext = createContext<PermissionContextValue | null>(null);

export function PermissionProvider({ workspace, debugCatalog, children }: {
  workspace: WorkspaceContext;
  debugCatalog: PermissionCatalog | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [previewRoleId, setPreviewRoleId] = useState<number | null>(null);
  const previewRole = debugCatalog?.roles.find((role) => role.id === previewRoleId);
  const permissions = process.env.NODE_ENV === "development" && previewRole
    ? debugCatalog!.permissions.filter((permission) => previewRole.permissionIds.includes(permission.id))
      .map((permission) => permission.key).filter(isPermissionKey)
    : workspace.current?.permissions ?? [];
  useEffect(() => {
    const refresh = () => router.refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [router]);
  function switchStore(storeId: number) {
    setError(null);
    startTransition(async () => {
      const result = await selectStore(storeId);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }
  return (
    <PermissionContext.Provider value={{
      workspace, loading, error, switchStore, debugCatalog, previewRoleId: previewRole?.id ?? null,
      setPreviewRoleId, displayPermissions: permissions,
      hasPermission: (permission) => hasPermission(permissions, permission),
      hasAnyPermission: (items) => hasAnyPermission(permissions, items),
      hasAllPermissions: (items) => hasAllPermissions(permissions, items),
    }}>
      {children}
    </PermissionContext.Provider>
  );
}

export function usePermissions() {
  const context = useContext(PermissionContext);
  if (!context) throw new Error("PermissionProvider is missing.");
  return context;
}

export function PermissionGuard({ requirement, children, fallback = null, loadingFallback = null }: {
  requirement: PermissionRequirement;
  children: React.ReactNode;
  fallback?: React.ReactNode;
  loadingFallback?: React.ReactNode;
}) {
  const { displayPermissions, loading } = usePermissions();
  if (loading) return loadingFallback;
  return meetsRequirement(displayPermissions, requirement) ? children : fallback;
}
