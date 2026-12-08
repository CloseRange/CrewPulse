import { PlaceholderPage } from "@/components/placeholder-page";
import { requirePageAccess } from "@/lib/page-access";

export default async function RecognitionPage() {
  await requirePageAccess("/recognition");
  return <PlaceholderPage eyebrow="CELEBRATE THE GOOD" title="Recognition" description="Notice the moments that make a great team." />;
}
