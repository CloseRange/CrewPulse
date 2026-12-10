"use client";

import { useEffect, useState } from "react";
import { formatTaskCountdown } from "@/lib/task-countdown";

export function TaskCountdown({ target, timezone, opening = false }: {
  target: string; timezone: string; opening?: boolean;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, []);
  const time = new Date(target).getTime();
  const remaining = now === null ? null : time - now;
  const severity = !opening && remaining !== null
    ? remaining <= 60 * 60 * 1000 ? " critical" : remaining <= 24 * 60 * 60 * 1000 ? " approaching" : ""
    : "";
  const exact = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(time);
  return <span className={`assigned-countdown${severity}`} title={exact}>
    {now === null ? exact : formatTaskCountdown(time, now, opening)}
  </span>;
}
