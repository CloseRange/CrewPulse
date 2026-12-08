import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { signIn } from "@/app/actions/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const params = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="brand-lockup auth-brand" href="/"><span className="brand-mark">C</span><span className="brand-name">CrewPulse</span></Link>
        <p className="eyebrow">WELCOME BACK</p>
        <h1>Good to see you.</h1>
        <p className="auth-subtitle">Sign in to pick up where your team left off.</p>
        <AuthForm action={signIn} mode="login" nextPath={typeof params.next === "string" ? params.next : undefined} />
        <p className="auth-footnote">Use the username and PIN provided by your administrator.</p>
      </section>
    </main>
  );
}
