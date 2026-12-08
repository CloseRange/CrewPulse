import Link from "next/link";
import { PageHeading } from "@/components/page-heading";
import { PermissionGuard } from "@/components/permission-context";
import { requireWorkspace } from "@/lib/authorization";

export default async function SettingsPage() {
  const { user } = await requireWorkspace();
  return (
    <>
      <PageHeading eyebrow="YOUR WORKSPACE" title="Settings" description="Your account and workspace settings." />
      <section className="section-card">
        <h2>Personal settings</h2>
        <p>{[user.first_name, user.last_name].filter(Boolean).join(" ") || user.username}</p>
        <PermissionGuard requirement={{ any: ["roles.view", "roles.manage_permissions"] }}>
          <Link className="button-outline" href="/settings/roles">Roles &amp; permissions</Link>
        </PermissionGuard>
        {process.env.NODE_ENV === "development" && <Link className="button-outline" href="/debug/permissions">Permission debugger</Link>}
      </section>
    </>
  );
}
