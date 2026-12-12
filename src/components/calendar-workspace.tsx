"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { calendarAction } from "@/app/(app)/calendar/actions";
import { timeOffAction } from "@/app/(app)/time-off/actions";
import { useConfirmation } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { usePermissions } from "@/components/permission-context";
import { TeamDialog } from "@/components/team-dialog";
import { TeamAppearancePicker } from "@/components/team-appearance-picker";
import type { CalendarData } from "@/lib/calendar";
import { getTeamIcon } from "@/lib/team-appearance";
import "./assigned-tasks.css";
import "./calendar.css";

type Event = CalendarData["events"][number];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function dateLabel(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}
function monthOffset(month: string, offset: number) {
  const date = new Date(`${month}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
function eventTextColor(color: string) {
  const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] > 0.179 ? "#111827" : "#ffffff";
}
export function CalendarWorkspace({ data, initialCreate = false, timeOffEnabled = true }: { data: CalendarData; initialCreate?: boolean; timeOffEnabled?: boolean }) {
  const router = useRouter();
  const { displayPermissions, loading } = usePermissions();
  const { confirm, confirmationDialog } = useConfirmation();
  const canView = data.canViewStore && !loading && displayPermissions.includes("time_off.view_store");
  const canManage = data.canManageEvents && !loading && displayPermissions.includes("calendar.manage_events");
  const [selected, setSelected] = useState(data.today.startsWith(data.month.slice(0, 7)) ? data.today : data.month);
  const [eventForm, setEventForm] = useState<Event | "new" | null>(() =>
    initialCreate && data.canManageEvents && !data.events.some((event) => event.date ===
      (data.today.startsWith(data.month.slice(0, 7)) ? data.today : data.month)) ? "new" : null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("star");
  const [color, setColor] = useState("#6366F1");
  const [endDate, setEndDate] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const year = Number(data.month.slice(0, 4));
  const month = Number(data.month.slice(5, 7));
  const offset = new Date(`${data.month}T12:00:00Z`).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const requests = data.requests.filter((item) => item.isMine || canView);
  const dayRequests = requests.filter((item) => item.startDate <= selected && item.endDate >= selected);
  const dayEvents = data.events.filter((item) => item.date === selected);
  async function change(action: () => Promise<{ error?: string; success?: string }>) {
    setError(""); setPending(true);
    try {
      const result = await action();
      if (result.error || !result.success) { setError(result.error ?? "Unable to save the change."); return false; }
      setMessage(result.success); router.refresh(); return true;
    } catch (failure) {
      console.error("Calendar action failed:", failure);
      setError("Unable to reach the server. Try again."); return false;
    } finally { setPending(false); }
  }
  function editEvent(event: Event | "new") {
    setError(""); setTitle(event === "new" ? "" : event.title);
    setDescription(event === "new" ? "" : event.description);
    setIcon(event === "new" ? "star" : event.icon); setColor(event === "new" ? "#6366F1" : event.color); setEventForm(event);
  }
  return <>
    {confirmationDialog}
    <PageHeading eyebrow="SCHEDULING" title="Calendar" description="Store events and requested days off." />
    {message && <p className="assigned-toast" role="status">{message}</p>}
    {error && !requestOpen && !eventForm && <p className="assigned-error" role="alert">{error}</p>}
    <div className="calendar-layout">
      <section className="calendar-month" aria-label="Monthly calendar">
        <div className="calendar-heading">
          <div className="calendar-month-nav">
            {data.month > "1900-01-01" && <Link href={`/calendar?month=${monthOffset(data.month, -1)}`}
              aria-label="Previous month"><ChevronLeft size={18} /></Link>}
            <h2>{dateLabel(data.month, { month: "long", year: "numeric" })}</h2>
            {data.month < "9999-12-01" && <Link href={`/calendar?month=${monthOffset(data.month, 1)}`}
              aria-label="Next month"><ChevronRight size={18} /></Link>}
          </div>
          <Link className="calendar-today-link" href="/calendar" onClick={() => {
            if (data.today.startsWith(data.month.slice(0, 7))) setSelected(data.today);
          }}>Today</Link>
        </div>
        <p className="calendar-scroll-hint">Scroll sideways to see the full week.</p>
        <div className="calendar-grid-scroll"><div className="calendar-grid" aria-label={`${dateLabel(data.month, { month: "long", year: "numeric" })} calendar`}>
          {weekdays.map((day) => <div className="calendar-weekday" key={day} title={day}>
            <span className="calendar-weekday-full">{day.slice(0, 3)}</span><span className="calendar-weekday-short">{day.slice(0, 1)}</span></div>)}
          {Array.from({ length: offset }, (_, i) => <div className="calendar-empty" key={`empty-${i}`} aria-hidden="true" />)}
          {Array.from({ length: days }, (_, i) => {
            const day = `${data.month.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`;
            const event = data.events.find((item) => item.date === day);
            const leave = requests.filter((item) => item.startDate <= day && item.endDate >= day);
            const EventIcon = event ? getTeamIcon(event.icon) : null;
            return <button type="button" className={`calendar-day${selected === day ? " selected" : ""}${event ? " has-event" : ""}`}
              key={day} onClick={() => { setSelected(day); setError(""); }}
              style={event ? { backgroundColor: event.color, color: eventTextColor(event.color) } : undefined}
              aria-label={`${dateLabel(day, { dateStyle: "full" })}${event ? `, ${event.title}` : ""}${leave.length ? `, time off: ${leave.map((item) => item.isMine ? "You" : item.name).join(", ")}` : ""}`}
              aria-pressed={selected === day}>
              {event && EventIcon ? <span className={`calendar-event-heading${data.today === day ? " today" : ""}`}>
                <EventIcon size={16} aria-hidden="true" /><span>{event.title}</span></span>
                : <span className={`calendar-day-number${data.today === day ? " today" : ""}`}>{i + 1}</span>}
              {leave.length > 0 && <span className="calendar-day-items">{leave.map((item) =>
                <span className="calendar-item leave" key={item.id}>{item.isMine ? "You" : item.name}</span>)}</span>}
            </button>;
          })}
        </div></div>
      </section>
      <aside className="calendar-details" aria-label="Selected date details">
        <h2>{dateLabel(selected, { weekday: "long", month: "long", day: "numeric" })}</h2>
        <div className="calendar-details-actions">
          {timeOffEnabled && <button type="button" className="button-outline" onClick={() => { setError(""); setEndDate(selected); setRequestOpen(true); }}>Request day off</button>}
          {canManage && dayEvents.length === 0 && <button type="button" className="button-primary" onClick={() => editEvent("new")}><Plus size={16} /> Add event</button>}
        </div>
        <h3>Events</h3>
        {dayEvents.map((event) => <article className="calendar-detail-row" key={event.id}>
          <strong>{event.title}</strong>{event.description && <p>{event.description}</p>}
          {canManage && <div className="calendar-event-actions"><button type="button" onClick={() => editEvent(event)}>Edit</button>
            <button type="button" disabled={pending} onClick={() => void (async () => {
              if (await confirm({ title: "Delete event?", description: `Remove ${event.title} from the calendar.`, confirmLabel: "Delete", variant: "danger" }))
                await change(() => calendarAction({ operation: "delete", eventId: event.id }));
            })()}>Delete</button></div>}
        </article>)}
        {!dayEvents.length && <p className="assigned-notice">No events.</p>}
        <h3>Time off</h3>
        {dayRequests.map((item) => <article className="calendar-detail-row" key={item.id}>
          <strong>{item.isMine ? "Your request" : item.name}</strong>
          <p>{dateLabel(item.startDate, { dateStyle: "medium" })}{item.endDate !== item.startDate &&
            ` – ${dateLabel(item.endDate, { dateStyle: "medium" })}`}</p></article>)}
        {timeOffEnabled && !dayRequests.length && <p className="assigned-notice">{canView ? "No requests." : "You have no time off requested."}</p>}
        {timeOffEnabled && <Link href="/time-off" className="calendar-time-off-link">Manage your requests</Link>}
      </aside>
    </div>
    <TeamDialog open={requestOpen} title="Request time off" onClose={() => !pending && setRequestOpen(false)}>
      {requestOpen && <form className="assigned-form" onSubmit={(event) => { event.preventDefault();
        void change(() => timeOffAction({ operation: "save", requestId: null, startDate: selected, endDate }))
          .then((success) => { if (success) setRequestOpen(false); }); }}>
        <p>First day off: {dateLabel(selected, { dateStyle: "full" })}</p>
        <label>Last day off<input type="date" min={selected} value={endDate} required onChange={(event) => setEndDate(event.target.value)} /></label>
        {error && <p role="alert" className="assigned-error">{error}</p>}
        <button className="button-primary" disabled={pending}>Submit request</button>
      </form>}
    </TeamDialog>
    <TeamDialog open={eventForm !== null && canManage} title={eventForm === "new" ? "Add event" : "Edit event"}
      onClose={() => !pending && setEventForm(null)}>
      {eventForm && canManage && <form className="assigned-form" onSubmit={(event) => { event.preventDefault();
        void change(() => calendarAction({ operation: "save", eventId: eventForm === "new" ? null : eventForm.id,
          date: selected, title, description, icon, color })).then((success) => { if (success) setEventForm(null); }); }}>
        <p>{dateLabel(selected, { dateStyle: "full" })}</p>
        <label>Event title<input value={title} maxLength={150} required onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Description (optional)<textarea value={description} maxLength={5000} onChange={(event) => setDescription(event.target.value)} /></label>
        <TeamAppearancePicker icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor}
          disabled={pending} label="Event appearance" />
        {error && <p role="alert" className="assigned-error">{error}</p>}
        <button className="button-primary" disabled={pending}>Save event</button>
      </form>}
    </TeamDialog>
  </>;
}
