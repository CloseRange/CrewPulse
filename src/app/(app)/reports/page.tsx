import { PlaceholderPage } from "@/components/placeholder-page";
import { requirePageAccess } from "@/lib/page-access";

export default async function ReportsPage() {
  await requirePageAccess("/reports");
  return <PlaceholderPage eyebrow="STORE INSIGHTS" title="Reports" description="Understand how your people and daily operations are doing." />;
}
