import { PlaceholderPage } from "@/components/placeholder-page";
import { requirePageAccess } from "@/lib/page-access";

export default async function CommunicationPage() {
  await requirePageAccess("/communication");
  return <PlaceholderPage eyebrow="STAY CONNECTED" title="Communication" description="Keep your people aligned with clear, helpful updates." />;
}
