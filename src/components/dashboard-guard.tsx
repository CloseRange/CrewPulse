"use client";

import type { ReactNode } from "react";
import { usePermissions } from "@/components/permission-context";

export function DashboardGuard({ actorId, storeId, children }: { actorId: number; storeId: number; children: ReactNode }) {
  const { workspace, loading, previewRoleId } = usePermissions();
  if (loading || workspace.user.id !== actorId || workspace.current?.store.id !== storeId)
    return <p role="status">Loading your selected store&apos;s dashboard…</p>;
  if (previewRoleId !== null) return <p>Exit role preview to view your dashboard.</p>;
  return children;
}
