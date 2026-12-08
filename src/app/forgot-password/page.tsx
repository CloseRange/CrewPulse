import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { requestPasswordReset } from "@/app/actions/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="brand-lockup auth-brand" href="/"><span className="brand-mark">C</span><span className="brand-name">CrewPulse</span></Link>
        <p className="eyebrow">ACCOUNT RECOVERY</p>
        <h1>Reset your password.</h1>
        <p className="auth-subtitle">We’ll send a secure link if an account matches that email.</p>
        {isSupabaseConfigured() ? (
          <AuthForm action={requestPasswordReset} mode="forgot" />
        ) : (
          <p className="inline-error">Password recovery is unavailable until Supabase is configured in <code>.env.local</code>.</p>
        )}
      </section>
    </main>
  );
}
