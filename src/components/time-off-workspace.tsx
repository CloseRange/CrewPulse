"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { timeOffAction } from "@/app/(app)/time-off/actions";
import { useConfirmation } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { usePermissions } from "@/components/permission-context";
import { TeamDialog } from "@/components/team-dialog";
import type { TimeOffData } from "@/lib/time-off";
import "./assigned-tasks.css";
import "./time-off.css";

type Request = TimeOffData["requests"][number];
function date(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
}

export function TimeOffWorkspace({ data, initialView = "mine", initialCreate = false, initialSettings = false }: {
  data: TimeOffData; initialView?: "mine" | "store"; initialCreate?: boolean; initialSettings?: boolean;
}) {
  const router = useRouter();
  const { displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const canView = data.canViewStore && !loading && displayPermissions.includes("time_off.view_store");
  const canPolicy = data.canManagePolicy && !loading && displayPermissions.includes("time_off.manage_policy");
  const [view, setView] = useState<"mine" | "store">(
    initialView === "store" && data.canViewStore && displayPermissions.includes("time_off.view_store") ? "store" : "mine");
  const [editing, setEditing] = useState<Request | "new" | null>(initialCreate ? "new" : null);
  const [settings, setSettings] = useState(initialSettings && data.canManagePolicy && displayPermissions.includes("time_off.manage_policy"));
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [noticeDays, setNoticeDays] = useState(data.noticeDays);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requests = view === "store" && canView
    ? data.requests.filter((item) => item.endDate >= data.today) : data.requests.filter((item) => item.isMine);
  function open(request: Request | "new") {
    setError(""); setStart(request === "new" ? "" : request.startDate);
    setEnd(request === "new" ? "" : request.endDate); setEditing(request);
  }
  async function change(value: Record<string, unknown>) {
    setError(""); setPending(true);
    try {
      const result = await timeOffAction(value);
      if (result.error || !result.success) { setError(result.error ?? "Unable to save time off."); return false; }
      setNotice(result.success); router.refresh(); return true;
    } catch (failure) {
      console.error("Time-off action failed:", failure);
      setError("Unable to reach the server. Try again."); return false;
    } finally { setPending(false); }
  }
  return <>
    {confirmationDialog}
    <PageHeading eyebrow="SCHEDULING" title="Time Off" description="Submit and manage your requested days off."
      action={<button className="button-primary" type="button" onClick={() => open("new")}><Plus size={17} /> Request time off</button>} />
    {notice && <p className="assigned-toast" role="status">{notice}</p>}
    {error && !editing && !settings && <p className="assigned-error" role="alert">{error}</p>}
    <div className="assigned-subtabs">
      <button type="button" aria-pressed={view === "mine"} onClick={() => setView("mine")}>My requests</button>
      {canView && <button type="button" aria-pressed={view === "store"} onClick={() => setView("store")}>Store requests</button>}
      {canPolicy && <button type="button" onClick={() => { setError(""); setNoticeDays(data.noticeDays); setSettings(true); }}>Settings</button>}
    </div>
    {view === "store" && canView && <p className="assigned-notice">Requests with today or future days, including your own.</p>}
    <div className="time-off-list">{requests.map((item) => <article className="time-off-row" key={item.id}>
      <div><strong>{view === "store" && canView ? `${item.name}: ` : ""}{date(item.startDate)}{item.endDate !== item.startDate && ` – ${date(item.endDate)}`}</strong>
        <small>Submitted {date(item.submittedDate)}</small>
        {item.shortNotice && <span className="time-off-warning">Less than {data.noticeDays} days&apos; notice</span>}</div>
      {item.isMine && <div className="time-off-actions"><button type="button" className="button-outline" onClick={() => open(item)}>Edit</button>
        <button type="button" className="button-outline" disabled={pending} onClick={() => void (async () => {
          if (await confirm({ title: "Delete this request?", description: "This removes your time-off request.", confirmLabel: "Delete" }))
            await change({ operation: "delete", requestId: item.id });
        })()}>Delete</button></div>}
    </article>)}</div>
    {!requests.length && <p className="assigned-notice">No requests in this view.</p>}
    <TeamDialog open={editing !== null} title={editing === "new" ? "Request time off" : "Edit request"}
      className="time-off-drawer" onClose={() => !pending && setEditing(null)}>
      {editing && <form className="assigned-form" onSubmit={(event) => {
        event.preventDefault();
        void change({ operation: "save", requestId: editing === "new" ? null : editing.id, startDate: start, endDate: end })
          .then((success) => { if (success) setEditing(null); });
      }}>
        <p className="assigned-notice">Requests with less than {data.noticeDays} days&apos; notice are flagged for managers. Editing retains the original submission date.</p>
        {error && <p className="assigned-error" role="alert">{error}</p>}
        <label>First day off<input type="date" required value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <label>Last day off<input type="date" required min={start || undefined} value={end} onChange={(event) => setEnd(event.target.value)} /></label>
        <div className="directory-dialog-actions"><button type="button" className="button-outline" onClick={() => setEditing(null)} disabled={pending}>Cancel</button>
          <button className="button-primary" disabled={pending}>Save request</button></div>
      </form>}
    </TeamDialog>
    <TeamDialog open={settings && canPolicy} title="Time-off settings" onClose={() => !pending && setSettings(false)}>
      <form className="assigned-form" onSubmit={(event) => { event.preventDefault();
        void change({ operation: "policy", noticeDays }).then((success) => { if (success) setSettings(false); }); }}>
        {error && <p className="assigned-error" role="alert">{error}</p>}
        <label>Advance notice warning (days)<input type="number" min={0} max={365} required value={noticeDays}
          onChange={(event) => setNoticeDays(event.target.value === "" ? -1 : Number(event.target.value))} /></label>
        <p className="assigned-notice">Requests are still allowed with less notice. Changes apply to the displayed warning for existing requests.</p>
        <button className="button-primary" disabled={pending}>Save settings</button>
      </form>
    </TeamDialog>
  </>;
}
