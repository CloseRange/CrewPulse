export function formatTaskCountdown(target: number, now: number, opening = false): string {
  const difference = target - now;
  if (Math.abs(difference) < 1000) return opening ? "Available now" : "Due now";
  if (opening && difference < 0) return "Available now";
  const seconds = Math.floor(Math.abs(difference) / 1000);
  const units = [
    { name: "day", seconds: 86400 },
    { name: "hour", seconds: 3600 },
    { name: "minute", seconds: 60 },
    { name: "second", seconds: 1 },
  ];
  const unit = units.find((value) => seconds >= value.seconds)!;
  const count = Math.floor(seconds / unit.seconds);
  const duration = `${count} ${unit.name}${count === 1 ? "" : "s"}`;
  if (opening) return `Opens in ${duration}`;
  return difference < 0 ? `${duration} overdue` : `${duration} left`;
}
