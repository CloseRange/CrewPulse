"use client";

export default function EmployeesError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="section-card" role="alert">
    <h2>Employees could not be loaded</h2>
    <p>Check the database connection and try again.</p>
    <button className="button-outline" type="button" onClick={reset}>Try again</button>
  </section>;
}
