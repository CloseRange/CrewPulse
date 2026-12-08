import { PageHeading } from "@/components/page-heading";
import { requireWorkspace } from "@/lib/authorization";

export default async function DashboardPage() {
  const { current } = await requireWorkspace();
  return (
    <>
      <PageHeading eyebrow="YOUR WORKSPACE" title="A good day starts here."
        description={current ? `Welcome to ${current.store.name ?? "your store"}${current.store.number ? ` · #${current.store.number}` : ""}.` : "Your account has no active store memberships."} />
      <section className="section-card">
        {current ? <p>Your current role is {current.role?.name ?? "not assigned"}.</p> : <p>Ask an administrator to add you to a store.</p>}
      </section>
    </>
  );
}
