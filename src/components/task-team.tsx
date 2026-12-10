import { createElement } from "react";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";

export function TaskTeam({ name, icon, color }: { name: string; icon: string | null; color: string | null }) {
  const teamColor = getTeamColor(color);
  return <span className="task-team"><span className="task-team-icon" style={{ color: teamColor, backgroundColor: `${teamColor}20` }}>
    {createElement(getTeamIcon(icon), { size: 17, "aria-hidden": true })}</span><strong>{name}</strong></span>;
}
