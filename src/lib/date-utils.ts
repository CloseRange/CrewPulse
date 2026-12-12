/**
 * Format a date string in YYYY-MM-DD format to a readable string
 */
export function formatDate(dateString: string): string {
  const date = new Date(dateString + "T00:00:00Z");
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/**
 * Format a date range from start to end date
 */
export function formatDateRange(startString: string, endString: string): string {
  const start = new Date(startString + "T00:00:00Z");
  const end = new Date(endString + "T00:00:00Z");

  const startFmt = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const endFmt = end.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return `${startFmt} - ${endFmt}`;
}

/**
 * Format time in HH:MM format to a readable string
 */
export function formatTime(timeString: string): string {
  if (!timeString) return "";
  const [hours, minutes] = timeString.split(":").slice(0, 2);
  const hour = parseInt(hours || "0", 10);
  const min = parseInt(minutes || "0", 10);

  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;

  return `${displayHour}:${min.toString().padStart(2, "0")} ${period}`;
}

/**
 * Format a time range
 */
export function formatTimeRange(startTime: string, endTime: string): string {
  return `${formatTime(startTime)} - ${formatTime(endTime)}`;
}

/**
 * Parse ISO date string to Date object (UTC)
 */
export function parseDate(dateString: string): Date {
  return new Date(dateString + "T00:00:00Z");
}

/**
 * Get today's date as YYYY-MM-DD string
 */
export function todayString(): string {
  return new Date().toISOString().split("T")[0];
}

/**
 * Add days to a date string
 */
export function addDays(dateString: string, days: number): string {
  const date = parseDate(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split("T")[0];
}

/**
 * Calculate days between two date strings
 */
export function daysBetween(startString: string, endString: string): number {
  const start = parseDate(startString);
  const end = parseDate(endString);
  return Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Check if a date is in the past
 */
export function isPast(dateString: string): boolean {
  return parseDate(dateString) < new Date();
}

/**
 * Check if a date is today
 */
export function isToday(dateString: string): boolean {
  const today = todayString();
  return dateString === today;
}

/**
 * Check if a date is in the future
 */
export function isFuture(dateString: string): boolean {
  return parseDate(dateString) > new Date();
}
