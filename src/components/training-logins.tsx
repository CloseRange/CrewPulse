"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Search } from "lucide-react";
import { saveTrainingLogin } from "@/app/actions/training-logins";
import { PageHeading } from "@/components/page-heading";
import { TeamDialog } from "@/components/team-dialog";
import { usePermissions } from "@/components/permission-context";
import type { TrainingLogin } from "@/lib/training-logins";
import "./training-logins.css";

export function TrainingLogins({ actorId, storeId, storeName, logins }: {
  actorId: number; storeId: number; storeName: string; logins: TrainingLogin[];
}) {
  const router = useRouter();
  const { workspace, loading } = usePermissions();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<TrainingLogin | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const matches = !loading && workspace.user.id === actorId && workspace.current?.store.id === storeId;
  useEffect(() => {
    function openLinkedLogin() {
      if (!matches || !/^#employee-[1-9]\d*$/.test(window.location.hash)) return;
      const element = document.getElementById(window.location.hash.slice(1));
      if (element instanceof HTMLDetailsElement) { element.open = true; element.scrollIntoView({ block: "nearest" }); }
    }
    openLinkedLogin();
    window.addEventListener("hashchange", openLinkedLogin);
    return () => window.removeEventListener("hashchange", openLinkedLogin);
  }, [matches]);
  if (!matches) return <p role="status">Loading training logins for your selected store…</p>;
  const visible = logins.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="training-logins">
    <Link href="/settings" className="training-logins-back">← Back to settings</Link>
    <PageHeading eyebrow="YOUR STORE" title="Training logins" description={`Shared training login notes for ${storeName}.`} />
    <p className="training-logins-notice">Everyone at a shared store can view and edit these notes. A password is shared across all stores the employee belongs to. Do not use a CrewPulse PIN or a personal password.</p>
    <label className="training-logins-search"><Search size={18} aria-hidden="true" />
      <input aria-label="Search employees" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search employees" /></label>
    {message && !editing && <p className={message.error ? "training-logins-error" : "training-logins-message"} role={message.error ? "alert" : "status"}>{message.text}</p>}
    <div className="training-logins-list">
      {visible.map((person) => <details className="training-login" key={person.id} id={`employee-${person.id}`}>
        <summary><span className="training-login-icon"><KeyRound size={18} aria-hidden="true" /></span>
          <span><strong>{person.name}{person.id === actorId ? " (you)" : ""}</strong><small>Training login</small></span>
          <span className="training-login-view">View</span></summary>
        <div className="training-login-details">
          <dl><div><dt>Username</dt><dd>{person.username || "Not set"}</dd></div>
            <div><dt>Training password</dt><dd>{person.password || "Not set"}</dd></div></dl>
          <button type="button" className="button-outline" onClick={() => { setMessage(null); setEditing(person); }}>Edit password</button>
        </div>
      </details>)}
      {!visible.length && <p className="training-logins-empty">No employees found.</p>}
    </div>
    <TeamDialog open={editing !== null} title="Edit training password" onClose={() => { if (!pending) setEditing(null); }}>
      {editing && <form className="training-login-form" onSubmit={(event) => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get("password");
        startTransition(async () => {
          setMessage(null);
          try {
            const result = await saveTrainingLogin({ storeId, userId: editing.id, password });
            if (result.error || !result.success) { setMessage({ text: result.error ?? "Unable to save.", error: true }); return; }
            setEditing(null); setMessage({ text: result.success, error: false }); router.refresh();
          } catch (error) {
            console.error("Unable to save training login:", error);
            setMessage({ text: "Unable to reach the server. Try again.", error: true });
          }
        });
      }}>
        <p>For {editing.name}. The username is the employee&apos;s CrewPulse username.</p>
        <label>Training password<input name="password" type="text" defaultValue={editing.password ?? ""} maxLength={200} autoComplete="off" /></label>
        <p>Leave blank to remove the note. Everyone at a shared store can view and edit it.</p>
        {message?.error && <p role="alert" className="training-logins-error">{message.text}</p>}
        <button className="button-primary" disabled={pending}>{pending ? "Saving…" : "Save password"}</button>
      </form>}
    </TeamDialog>
  </div>;
}
