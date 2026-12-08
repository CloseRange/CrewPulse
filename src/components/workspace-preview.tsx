import Link from "next/link";
import { PageHeading } from "@/components/page-heading";

export function WorkspacePreview({ section }: { section: "dashboard" | "employees" | "teams" | "organization" }) {
  const content = {
    dashboard: {
      eyebrow: "YOUR WORKSPACE",
      title: "A good day starts here.",
      description: "Explore the CrewPulse workspace.",
    },
    employees: {
      eyebrow: "PEOPLE",
      title: "Your people, at a glance.",
      description: "Employee management is not connected to username and PIN accounts yet.",
    },
    teams: {
      eyebrow: "PEOPLE & CULTURE",
      title: "Better together.",
      description: "Team management is not connected to username and PIN accounts yet.",
    },
    organization: {
      eyebrow: "ORGANIZATION SETUP",
      title: "Start your workspace.",
      description: "Organization setup is not connected to username and PIN accounts yet.",
    },
  }[section];

  return (
    <>
      <PageHeading {...content} />
      <section className="section-card">
        <p>Store data and management features are not available with username and PIN accounts yet.</p>
        {section === "dashboard" && <Link className="button-primary" href="/tasks">Explore the task preview</Link>}
      </section>
    </>
  );
}
