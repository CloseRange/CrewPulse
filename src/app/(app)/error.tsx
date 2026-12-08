"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("CrewPulse route failed:", error);
  }, [error]);

  return (
    <section className="route-error" role="alert">
      <p className="eyebrow">SOMETHING WENT WRONG</p>
      <h1>This workspace could not be loaded.</h1>
      <p>Please retry. If the problem continues, contact your organization administrator.</p>
      {error.digest && <span className="error-reference">Reference: {error.digest}</span>}
      <button className="button-primary" onClick={() => reset()} type="button">Try again</button>
    </section>
  );
}
