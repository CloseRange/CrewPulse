import { UsersRound } from "lucide-react";
import { teamIcons } from "@/lib/team-icons";

export { teamIcons };

export const teamColors = ["#6366F1", "#2563EB", "#0D9488", "#16A34A", "#D97706", "#DC2626", "#8B5CF6"];

export function getTeamIcon(icon: string | null) {
  return Object.entries(teamIcons).find(([name]) => name === icon)?.[1] ?? UsersRound;
}

export function getTeamColor(color: string | null) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#6366F1";
}
