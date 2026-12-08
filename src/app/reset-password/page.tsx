import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { updatePassword } from "@/app/actions/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="brand-lockup auth-brand" href="/"><span className="brand-mark">C</span><span className="brand-name">CrewPulse</span></Link>
        <p className="eyebrow">SECURE YOUR ACCOUNT</p>
        <h1>Choose a new password.</h1>
        <p className="auth-subtitle">Use at least 8 characters. Your reset link must still be valid.</p>
        {isSupabaseConfigured() ? (
          <AuthForm action={updatePassword} mode="reset" />
        ) : (
          <p className="inline-error">Password reset is unavailable until Supabase is configured.</p>
        )}
      </section>
    </main>
  );
}
