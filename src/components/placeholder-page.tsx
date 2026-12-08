import { ArrowUpRight, Sparkles } from "lucide-react";
import { PageHeading } from "@/components/page-heading";

export function PlaceholderPage({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <>
      <PageHeading eyebrow={eyebrow} title={title} description={description} />
      <section className="placeholder-card">
        <div className="placeholder-icon"><Sparkles size={22} /></div>
        <p className="eyebrow">ON THE ROADMAP</p>
        <h2>This space is being built with care.</h2>
        <p>This module is not active yet. Your organization’s information will appear here when the feature is ready.</p>
        <span className="placeholder-link">Explore the workspace <ArrowUpRight size={15} /></span>
      </section>
    </>
  );
}
