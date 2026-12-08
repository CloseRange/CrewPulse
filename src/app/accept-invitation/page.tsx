import type { Metadata } from "next";
import Link from "next/link";
import { AcceptInvitationForm } from "@/components/management-forms";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Accept invitation" };

export default async function AcceptInvitationPage({
  searchParams,
}: PageProps<"/accept-invitation">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="brand-lockup auth-brand" href="/"><span className="brand-mark">C</span><span className="brand-name">CrewPulse</span></Link>
        <p className="eyebrow">YOUR TEAM IS WAITING</p>
        <h1>Accept your invitation.</h1>
        {!/^[0-9a-f]{64}$/i.test(token) ? (
          <p className="inline-error">This invitation link is invalid or incomplete.</p>
        ) : !isSupabaseConfigured() ? (
          <p className="inline-error">Invitations are unavailable until Supabase is configured.</p>
        ) : (
          <InvitationContent token={token} />
        )}
      </section>
    </main>
  );
}

async function InvitationContent({ token }: { token: string }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Unable to check your sign-in: ${error.message}`);

  if (!user) {
    const next = `/accept-invitation?token=${encodeURIComponent(token)}`;
    return (
      <>
        <p className="auth-subtitle">Sign in with the email address that received this invitation to continue.</p>
        <Link className="button-primary auth-continue" href={`/login?next=${encodeURIComponent(next)}`}>Sign in to continue</Link>
      </>
    );
  }

  return (
    <>
      <p className="auth-subtitle">You’re signed in as <strong>{user.email}</strong>. Accepting will add your account to the invited store.</p>
      <AcceptInvitationForm token={token} />
    </>
  );
}
