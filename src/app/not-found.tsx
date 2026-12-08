import Link from "next/link";

export default function NotFound() {
  return (
    <main className="setup-screen">
      <section className="setup-card">
        <span className="brand-mark">C</span>
        <p className="eyebrow">NOT FOUND</p>
        <h1>This page isn’t here.</h1>
        <p>The link may be incorrect, or you may not have access to this page.</p>
        <Link className="button-primary" href="/">Back to CrewPulse</Link>
      </section>
    </main>
  );
}
