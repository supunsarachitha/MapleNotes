// The scheduled backup to a folder (Settings → Administration → Backup to a folder): plain-words texts and small sums
// for the card and the failure banner. The server (Features/Backup) does the work; nothing here talks to it.

import type { BackupError, BackupProblem, BackupProgress, BackupSettings, BackupStep } from "./types";

/** The time a new schedule starts with. */
export const DEFAULT_BACKUP_TIME = "03:00";

/** Where the docs explain mounting a share and restoring. */
export const BACKUP_DOCS_URL = "https://github.com/supunsarachitha/MapleNotes/blob/main/docs/backups.md";

/**
 * The schedule a new setup starts with: 03:00 in the administrator's own time zone, or UTC when the account follows
 * the device (Automatic), so the stored time never depends on which device was used.
 */
export function backupDefaults(accountTimeZone: string): BackupSettings {
  return { timeOfDay: DEFAULT_BACKUP_TIME, timeZone: accountTimeZone || "UTC", verifyAfterUpload: true };
}

/** A short title and what to do about a failure, by its code. */
export function errorAdvice(error: BackupError | null): { title: string; advice: string } {
  switch (error) {
    case "NotConfigured":
      return { title: "Not set up", advice: "Whoever runs the server sets MAPLE_BACKUP_DIR and mounts the backup folder there." };
    case "NotConnected":
      return {
        title: "Backup folder not connected",
        advice:
          "Check that the NAS is switched on and that the share is mounted at this path. If the NAS was off when Maple Notes " +
          "started, restart the container once the NAS is back.",
      };
    case "AccessDenied":
      return {
        title: "Not allowed to write",
        advice:
          "Give the container's user write access: add uid=1654,gid=1654 to the mount options, and let the NAS account write " +
          "(and delete) in that folder.",
      };
    case "NoSpace":
      return {
        title: "Backup folder full",
        advice: "Free some space on the NAS or use a bigger share. Maple Notes removes its own old copies after each good backup.",
      };
    case "VerifyFailed":
      return {
        title: "The copy didn't check out",
        advice: "What was read back differed from what was written, so the copy was deleted. Check the NAS's disks, then back up again.",
      };
    case "TimedOut":
      return {
        title: "Took too long",
        advice: "The folder stopped answering, or the backup ran for over 4 hours. Check the NAS and its network.",
      };
    case "Stopped":
      return { title: "Stopped", advice: "The backup was stopped before it finished; nothing was kept from it." };
    default:
      return { title: "Backup failed", advice: "Back up again; if it keeps failing, check the server's log." };
  }
}

/** A run's start for the history list, short enough for one line on a phone: "Fri, Dec 4, 03:00". */
export function runDateText(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}

/** The advice for a failure, unless its message already says what to do (the server's own advice). */
export function extraAdvice(error: BackupError | null, message: string | null): string | null {
  const { advice } = errorAdvice(error);
  if (error === "AccessDenied" && message?.includes("uid=1654")) return null;
  return advice;
}

/** "2 min 41 s", "45 s", "1 h 3 min". */
export function durationText(startIso: string, endIso: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** "3 days", "5 hours", "less than an hour": how old the last good copy is. */
export function ageText(fromIso: string, now: Date = new Date()): string {
  const hours = (now.getTime() - Date.parse(fromIso)) / 3_600_000;
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 2) return `${Math.floor(hours)} hours`;
  return hours >= 1 ? "an hour" : "less than an hour";
}

/** The banner's sentence: what is failing and how old the last good copy is. */
export function problemText(problem: BackupProblem, now: Date = new Date()): string {
  const head =
    problem.consecutiveFailures >= 2
      ? `Backups have failed ${problem.consecutiveFailures} times in a row.`
      : "No backup has worked for more than 36 hours.";
  const age = problem.lastSuccessAtUtc
    ? ` The last good copy is ${ageText(problem.lastSuccessAtUtc, now)} old.`
    : " There is no good copy yet.";
  return head + age;
}

export const STEPS: { step: BackupStep; label: string }[] = [
  { step: "Snapshot", label: "Copy of the database" },
  { step: "Files", label: "Files" },
  { step: "KeyRing", label: "Key ring" },
  { step: "Verify", label: "Read back and check the copy" },
  { step: "Retention", label: "Remove old copies" },
];

/** How far a run is, 0 to 100: the database copy, then writing (most of it), then reading back and old copies. */
export function progressPercent(progress: BackupProgress, verify: boolean): number {
  const share = (done: number, total: number) => (total > 0 ? Math.min(1, done / total) : 0);
  const writeEnd = verify ? 60 : 95;
  switch (progress.step) {
    case "Snapshot":
      return 2;
    case "Files":
    case "KeyRing":
      return Math.round(5 + (writeEnd - 5) * share(progress.bytesDone, progress.bytesTotal));
    case "Verify":
      return Math.round(writeEnd + (97 - writeEnd) * share(progress.bytesDone, progress.bytesTotal));
    case "Retention":
      return 98;
  }
}

/** The most copies retention keeps, and the space they need at today's size. */
export function spaceEstimate(
  serverBytes: number,
  keepDaily: number,
  keepWeekly: number,
  keepMonthly: number,
): { copies: number; bytes: number } {
  const copies = keepDaily + keepWeekly + keepMonthly;
  return { copies, bytes: copies * serverBytes };
}

/** Time zones for the schedule: the list the browser knows, with UTC and the current choice always in it. */
export function zoneChoices(current: string): string[] {
  const known = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set(["UTC", current, ...known])].filter(Boolean);
}

/** A run start as the schedule's own zone shows it: "Fri, Dec 4, 03:00 (Asia/Colombo)". */
export function scheduledText(iso: string, timeZone: string): string {
  const when = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
  return `${when} (${timeZone})`;
}
