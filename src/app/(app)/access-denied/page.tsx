import Link from "next/link";

export default function AccessDeniedPage() {
  return (
    <section className="section-card">
      <h1>Access denied</h1>
      <p>You do not have permission to access this page in the selected store.</p>
      <Link className="button-outline" href="/dashboard">Return to overview</Link>
    </section>
  );
}
