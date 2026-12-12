import { CalendarWorkspace } from "@/components/calendar-workspace";
import { requireWorkspace } from "@/lib/authorization";
import { getCalendar } from "@/lib/calendar";

export default async function CalendarPage({ searchParams }: {
  searchParams: Promise<{ month?: string | string[]; create?: string }>;
}) {
  const workspace = await requireWorkspace();
  if (!workspace.current) return <p>Select an active store to view the calendar.</p>;
  const { month, create } = await searchParams;
  if (month !== undefined && (typeof month !== "string" || !/^(19\d\d|[2-9]\d{3})-(0[1-9]|1[0-2])$/.test(month)))
    return <p role="alert">Choose a valid calendar month.</p>;
  const data = await getCalendar(workspace, month ? `${month}-01` : null);
  return <CalendarWorkspace key={`${workspace.current.store.id}:${workspace.user.id}:${data.month}:${create ?? ""}`} data={data} initialCreate={create === "1"} />;
}
