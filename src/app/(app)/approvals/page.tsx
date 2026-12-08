import { PlaceholderPage } from "@/components/placeholder-page";
import { requirePageAccess } from "@/lib/page-access";

export default async function ApprovalsPage() {
  await requirePageAccess("/approvals");
  return <PlaceholderPage eyebrow="TASK MANAGEMENT" title="Approvals" description="Review submitted work and help your team stay on track." />;
}
