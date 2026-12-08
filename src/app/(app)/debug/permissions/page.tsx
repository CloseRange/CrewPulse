import { notFound } from "next/navigation";
import { PageHeading } from "@/components/page-heading";
import { PermissionDebugger } from "@/components/permission-debugger";

export default function PermissionDebugPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <>
      <PageHeading eyebrow="DEVELOPMENT" title="Permission debugger"
        description="Inspect your actual store permissions and preview client-side role visibility." />
      <PermissionDebugger />
    </>
  );
}
