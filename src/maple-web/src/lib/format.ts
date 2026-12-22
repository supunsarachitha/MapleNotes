import { calendarDay, chosenTimeZone } from "./dates";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const formatters = new Map<string, Intl.DateTimeFormat>();

/** A date formatter in the chosen time zone (made once per zone). */
function zoned(name: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const timeZone = chosenTimeZone();
  const key = `${name} ${timeZone ?? ""}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(undefined, { ...options, timeZone });
    formatters.set(key, format);
  }
  return format;
}
const absolute = () => zoned("absolute", { dateStyle: "medium", timeStyle: "short" });
const shortDate = () => zoned("short", { month: "short", day: "numeric" });
const shortDateWithYear = () => zoned("shortYear", { dateStyle: "medium" });
const clock = () => zoned("clock", { timeStyle: "short" });

/** "just now", "5 min. ago", "yesterday", "Sep 12", "Sep 12, 2024" — compact, feed-style. */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  if (abs < 7 * 86400) return relative.format(Math.round(seconds / 86400), "day");
  return calendarDay(date).getFullYear() === calendarDay(now).getFullYear()
    ? shortDate().format(date)
    : shortDateWithYear().format(date);
}

/** Full date and time, for tooltips. */
export function formatAbsolute(iso: string): string {
  return absolute().format(new Date(iso));
}

/** The time of day in the chosen time zone, in the device's language: "7:00 PM" or "19:00". */
export function formatClock(date: Date = new Date()): string {
  return clock().format(date);
}

/** A count with its noun: "1 note", "2,400 notes"; `many` defaults to `one` plus "s". */
export function countText(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** Human-readable byte size: "512 B", "1.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
