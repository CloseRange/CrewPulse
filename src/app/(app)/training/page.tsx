import { PlaceholderPage } from "@/components/placeholder-page";
import { requirePageAccess } from "@/lib/page-access";

export default async function TrainingPage() {
  await requirePageAccess("/training");
  return <PlaceholderPage eyebrow="TEAM DEVELOPMENT" title="Training" description="Build knowledge and confidence one step at a time." />;
}
