"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "@/app/actions/auth";

type AuthAction = (state: FormState, formData: FormData) => Promise<FormState>;

export function AuthForm({
  action,
  mode,
  nextPath,
}: {
  action: AuthAction;
  mode: "login" | "forgot" | "reset";
  nextPath?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="mt-8 space-y-5">
      {mode === "login" && (
        <>
          <label className="field-label">
            Username
            <input autoComplete="username" className="field-input" name="username" required type="text" />
          </label>
          <label className="field-label">
            PIN
            <input autoComplete="current-password" className="field-input" name="pin" required type="password" />
          </label>
          <input name="next" type="hidden" value={nextPath ?? ""} />
        </>
      )}
      {mode === "forgot" && (
        <label className="field-label">
          Email address
          <input autoComplete="email" className="field-input" name="email" required type="email" />
        </label>
      )}
      {mode === "reset" && (
        <>
          <label className="field-label">
            New password
            <input autoComplete="new-password" className="field-input" minLength={8} name="password" required type="password" />
          </label>
          <label className="field-label">
            Confirm password
            <input autoComplete="new-password" className="field-input" minLength={8} name="confirmPassword" required type="password" />
          </label>
        </>
      )}
      {state.error && <p aria-live="polite" className="text-sm text-[var(--error)]">{state.error}</p>}
      {state.success && <p aria-live="polite" className="text-sm text-[var(--success)]">{state.success}</p>}
      <button className="button-primary w-full" disabled={pending} type="submit">
        {pending ? "Please wait…" : mode === "login" ? "Sign in" : mode === "forgot" ? "Send reset link" : "Update password"}
      </button>
      {mode !== "login" && (
        <div className="text-center text-sm text-[var(--text-muted)]">
          <Link className="font-medium text-[var(--primary)] hover:underline" href="/login">Back to sign in</Link>
        </div>
      )}
    </form>
  );
}
