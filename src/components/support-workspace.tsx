"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bug, Lightbulb } from "lucide-react";
import { supportAction } from "@/app/actions/support";
import { PageHeading } from "@/components/page-heading";
import { TeamDialog } from "@/components/team-dialog";
import { usePermissions } from "@/components/permission-context";
import type { SupportItem } from "@/lib/support";
import "./support-workspace.css";

const statuses = {
  new: ["New", "Your submission has been received."],
  under_review: ["Under Review", "The team is reviewing your submission."],
  planned: ["Planned", "The team plans to work on this."],
  in_progress: ["In Progress", "The team is working on this."],
  resolved: ["Resolved", "The team has resolved this submission."],
  closed: ["Closed", "This submission has been closed."],
} as const;
type Status = keyof typeof statuses;

export function SupportWorkspace({ data, admin, canCreate, canRespond, actorId, storeId, from }: {
  data: SupportItem[]; admin: boolean; canCreate: boolean; canRespond: boolean; actorId: number; storeId: number; from: string;
}) {
  const router = useRouter();
  const { workspace, displayPermissions, loading, previewRoleId } = usePermissions();
  const [creating, setCreating] = useState<"bug" | "feature" | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [store, setStore] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const matches = !loading && workspace.user.id === actorId && workspace.current?.store.id === storeId;
  const canManage = admin && matches && workspace.user.is_global_admin && displayPermissions.includes("support.manage");
  const roleless = !workspace.current?.role && previewRoleId == null;
  if (!matches || (admin && !canManage) || (!admin && !roleless && !displayPermissions.includes("support.view_own")))
    return <p role="status">Support submissions are unavailable for the displayed role.</p>;
  const item = data.find((entry) => entry.id === selected);
  const filtered = data.filter((entry) => (!type || entry.type === type) && (!status || entry.status === status) &&
    (!store || String(entry.storeId) === store) && (!start || entry.createdAt.slice(0, 10) >= start) &&
    (!end || entry.createdAt.slice(0, 10) <= end) &&
    `${entry.title} ${entry.employee ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const stores = Array.from(new Map(data.filter((entry) => entry.storeId !== null).map((entry) => [entry.storeId, entry.store])).entries());
  function change(action: string, value: string, extra = "") {
    if (!item) return;
    setError(""); setMessage("");
    startTransition(async () => {
      try {
        const result = await supportAction({ id: item.id, action, value, extra });
        if (result.error) { setError(result.error); return; }
        setMessage("Submission updated."); router.refresh();
      } catch (failure) {
        console.error("Support update failed:", failure); setError("Unable to reach the server.");
      }
    });
  }
  function open(entry: SupportItem) {
    setSelected(entry.id); setError(""); setMessage("");
    if (!admin && entry.unread) startTransition(async () => {
      try {
        const result = await supportAction({ id: entry.id, action: "seen", value: entry.updatedAt, extra: "" });
        if (result.error) { setError(result.error); return; }
        router.refresh();
      } catch (failure) { console.error("Unable to mark support update read:", failure); setError("Unable to mark the update read."); }
    });
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set("type", creating ?? "");
    form.set("route", from);
    setError(""); setMessage("");
    startTransition(async () => {
      try {
        const response = await fetch("/api/support/submit", { method: "POST", body: form });
        const result: { error?: string } = await response.json();
        if (!response.ok) { setError(result.error ?? "Unable to submit."); return; }
        setCreating(null); setMessage("Your submission was received."); router.refresh();
      } catch (failure) { console.error("Support submission failed:", failure); setError("Unable to reach the server."); }
    });
  }
  return <>
    <PageHeading eyebrow={admin ? "GLOBAL ADMINISTRATION" : "CREWPULSE SUPPORT"} title={admin ? "Support Management" : "Help & Support"}
      description={admin ? "Review application feedback from across your organization." : "Report an application issue or share an idea for CrewPulse."} />
    {!admin && canCreate && (roleless || displayPermissions.includes("support.create")) && <div className="support-cards">
      <button type="button" className="support-card bug" onClick={() => { setError(""); setCreating("bug"); }}><Bug size={22} /><span><strong>Report a Bug</strong><small>Tell us what went wrong.</small></span></button>
      <button type="button" className="support-card feature" onClick={() => { setError(""); setCreating("feature"); }}><Lightbulb size={22} /><span><strong>Suggest a Feature</strong><small>Share an idea to improve CrewPulse.</small></span></button>
    </div>}
    {message && !item && <p role="status">{message}</p>}
    {admin && <div className="support-counts">
      <span><strong>{data.filter((entry) => entry.status === "new").length}</strong> New</span>
      <span><strong>{data.filter((entry) => entry.status === "in_progress").length}</strong> In progress</span>
      <span><strong>{data.filter((entry) => entry.status === "resolved").length}</strong> Resolved</span>
    </div>}
    <section className="support-section"><h2>{admin ? "Submissions" : "My Submissions"}</h2>
      {admin && <div className="support-filters">
        <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title or employee" /></label>
        <label>Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option><option value="bug">Bug</option><option value="feature">Feature</option></select></label>
        <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([key, labels]) => <option value={key} key={key}>{labels[0]}</option>)}</select></label>
        <label>Store<select value={store} onChange={(e) => setStore(e.target.value)}><option value="">All stores</option>{stores.map(([id, name]) => <option value={id ?? ""} key={id}>{name}</option>)}</select></label>
        <label>From<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>To<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </div>}
      {filtered.length ? <div className="support-list">{filtered.map((entry) => <button key={entry.id} type="button" className="support-row" onClick={() => open(entry)}>
        {entry.type === "bug" ? <Bug size={18} /> : <Lightbulb size={18} />}
        <span><strong>{entry.title}</strong><small>{entry.type === "bug" ? "Bug Report" : "Feature Request"} · {admin ? new Date(entry.createdAt).toLocaleString() : new Date(entry.createdAt).toLocaleDateString()}{admin && ` · ${entry.employee} · ${entry.store}`}</small></span>
        {!admin && entry.unread && <span className="support-unread">Update</span>}
        <span className={`support-status status-${entry.status}`}>{statuses[entry.status][0]}</span>
      </button>)}</div> : <p>No submissions found.</p>}
    </section>
    <TeamDialog open={creating !== null} title={creating === "bug" ? "Report a Bug" : "Suggest a Feature"} onClose={() => !pending && setCreating(null)} wide>
      {creating && <form className="support-form" onSubmit={(event) => void submit(event)}>
        <label>Title<input name="title" required maxLength={150} /></label>
        <label>Description<textarea name="description" required maxLength={10000} /></label>
        {creating === "bug" ? <><label>Steps to reproduce (optional)<textarea name="steps" maxLength={5000} /></label>
          <label>Expected behavior (optional)<textarea name="expected" maxLength={5000} /></label><input type="hidden" name="benefit" value="" /></>
          : <><label>How would this improve CrewPulse?<textarea name="benefit" required maxLength={5000} /></label>
            <input type="hidden" name="steps" value="" /><input type="hidden" name="expected" value="" /></>}
        <label>Screenshots (optional, up to three; 5 MB each)<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple /></label>
        <p>Do not include passwords, customer information, or sensitive personal information in screenshots.</p>
        <p>Browser, operating system, device type, application version and the originating page are included to help troubleshoot.</p>
        {error && <p role="alert" className="support-error">{error}</p>}
        <button className="button-primary" disabled={pending}>{pending ? "Submitting…" : "Submit"}</button>
      </form>}
    </TeamDialog>
    <TeamDialog open={Boolean(item)} title={item?.title ?? "Submission"} onClose={() => setSelected(null)} wide>
      {item && <div className="support-details">
        <p><span className={`support-status status-${item.status}`}>{statuses[item.status][0]}</span> {statuses[item.status][1]}</p>
        <p><strong>Description</strong><br />{item.description}</p>
        {item.steps && <p><strong>Steps to reproduce</strong><br />{item.steps}</p>}
        {item.expected && <p><strong>Expected behavior</strong><br />{item.expected}</p>}
        {item.benefit && <p><strong>How this helps</strong><br />{item.benefit}</p>}
        {item.fixVersion && <p>Fix version: {item.fixVersion}</p>}
        {admin && <p className="support-meta">{item.employee} · {item.store} · {new Date(item.createdAt).toLocaleString()}<br />
          App {item.version} · {item.route} · {item.browser} · {item.os} · {item.device}</p>}
        {item.attachments.length > 0 && <div className="support-attachments">{item.attachments.map((file) =>
          <a key={file.id} href={`/api/support/attachments/${file.id}`} target="_blank" rel="noreferrer" aria-label="Open attachment">
            <Image src={`/api/support/attachments/${file.id}`} alt="Support attachment" width={120} height={90} unoptimized /></a>)}</div>}
        <h3>Responses</h3>{item.responses.length ? item.responses.map((response, i) => <div className="support-response" key={i}>
          <small>{response.private ? "Private developer note" : "Developer response"} · {new Date(response.createdAt).toLocaleString()}</small><p>{response.body}</p></div>) : <p>No responses yet.</p>}
        <h3>Status history</h3>{item.history.map((entry, i) => <p key={i} className="support-meta">{statuses[entry.status as Status]?.[0] ?? entry.status} · {new Date(entry.createdAt).toLocaleString()}{entry.explanation && ` — ${entry.explanation}`}</p>)}
        {admin && <div className="support-admin">
          <h3>Management</h3>
          <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); change("status", String(f.get("status")), String(f.get("explanation"))); }}>
            <label>Status<select name="status" defaultValue={item.status} key={item.id}>{Object.entries(statuses).map(([key, labels]) => <option value={key} key={key}>{labels[0]}</option>)}</select></label>
            <label>Explanation (required when closing)<input name="explanation" maxLength={5000} /></label><button disabled={pending} className="button-outline">Update status</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); change("priority", String(new FormData(e.currentTarget).get("priority"))); }}>
            <label>Priority<select name="priority" defaultValue={item.priority ?? "normal"} key={item.id}>{["low", "normal", "high", "urgent"].map((value) => <option key={value}>{value}</option>)}</select></label><button disabled={pending} className="button-outline">Save priority</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); change("version", String(new FormData(e.currentTarget).get("version"))); }}>
            <label>Fix version<input name="version" maxLength={50} defaultValue={item.fixVersion} key={item.id} /></label><button disabled={pending} className="button-outline">Save version</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); change(String(f.get("action")), String(f.get("related")), String(f.get("reason"))); }}>
            <label>Related submission ID<input name="related" type="number" min="1" required /></label>
            <label>Action<select name="action"><option value="related">Link related</option><option value="duplicate">Mark duplicate and close</option></select></label>
            <label>Explanation for duplicate<input name="reason" maxLength={5000} /></label><button disabled={pending} className="button-outline">Save link</button>
          </form>
          {item.related.length > 0 && <p>Related submission IDs: {item.related.join(", ")}</p>}
          {canRespond && displayPermissions.includes("support.respond") && <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); change(String(f.get("visibility")), String(f.get("body"))); }}>
            <label>Response<textarea name="body" required maxLength={5000} /></label>
            <label>Visibility<select name="visibility"><option value="public">Public response</option><option value="private">Private developer note</option></select></label>
            <button disabled={pending} className="button-primary">Add response</button>
          </form>}
        </div>}
        {error && <p role="alert" className="support-error">{error}</p>}{message && <p role="status">{message}</p>}
      </div>}
    </TeamDialog>
  </>;
}
