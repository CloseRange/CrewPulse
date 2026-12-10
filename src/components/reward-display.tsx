import { Award, Gem } from "lucide-react";
import "./reward-display.css";

export function RewardDisplay({ applause, credits, compact = false }: {
  applause: number; credits: number; compact?: boolean;
}) {
  if (applause <= 0 && credits <= 0) return null;
  return <span className={`reward-display${compact ? " reward-display-compact" : ""}`}>
    {applause > 0 && <span className="reward-applause"><Award size={compact ? 16 : 19} aria-hidden="true" />
      <strong>{applause}</strong> {compact ? <abbr title="Applause Points">AP</abbr> : "Applause Points"}</span>}
    {credits > 0 && <span className="reward-credits"><Gem size={compact ? 16 : 19} aria-hidden="true" />
      <strong>{credits}</strong> {compact ? <abbr title="Crew Credits">CC</abbr> : "Crew Credits"}</span>}
  </span>;
}
