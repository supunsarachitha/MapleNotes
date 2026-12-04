import { describe, expect, it } from "vitest";
import { notificationFor, BACKUP_TAG } from "../sw/notify";
import {
  ageText,
  backupDefaults,
  durationText,
  errorAdvice,
  problemText,
  progressPercent,
  scheduledText,
  spaceEstimate,
  zoneChoices,
} from "./backup";
import type { BackupProgress } from "./types";

const progress = (changes: Partial<BackupProgress>): BackupProgress => ({
  runId: "r",
  trigger: "Scheduled",
  startedAtUtc: "2026-12-03T21:30:00Z",
  step: "Files",
  bytesDone: 0,
  bytesTotal: 100,
  filesDone: 0,
  filesTotal: 10,
  databaseBytes: 0,
  stopRequested: false,
  ...changes,
});

describe("backup texts", () => {
  it("starts at 03:00 in the account's zone, UTC when it is Automatic, with the read-back check on", () => {
    expect(backupDefaults("Asia/Colombo")).toEqual({ timeOfDay: "03:00", timeZone: "Asia/Colombo", verifyAfterUpload: true });
    expect(backupDefaults("")).toEqual({ timeOfDay: "03:00", timeZone: "UTC", verifyAfterUpload: true });
  });

  it("gives every error a title and advice", () => {
    for (const code of [
      "NotConfigured",
      "NotConnected",
      "AccessDenied",
      "NoSpace",
      "VerifyFailed",
      "Stopped",
      "TimedOut",
      "Failed",
      null,
    ] as const) {
      const { title, advice } = errorAdvice(code);
      expect(title.length).toBeGreaterThan(3);
      expect(advice.length).toBeGreaterThan(10);
    }
    expect(errorAdvice("NotConnected").title).toBe("Backup folder not connected");
  });

  it("writes durations and ages in words", () => {
    expect(durationText("2026-12-03T21:30:00Z", "2026-12-03T21:30:45Z")).toBe("45 s");
    expect(durationText("2026-12-03T21:30:00Z", "2026-12-03T21:32:41Z")).toBe("2 min 41 s");
    expect(durationText("2026-12-03T21:30:00Z", "2026-12-03T22:33:00Z")).toBe("1 h 3 min");
    const now = new Date("2026-12-06T21:30:00Z");
    expect(ageText("2026-12-03T21:30:00Z", now)).toBe("3 days");
    expect(ageText("2026-12-06T16:00:00Z", now)).toBe("5 hours");
    expect(ageText("2026-12-06T21:00:00Z", now)).toBe("less than an hour");
  });

  it("words the banner after failures or 36 hours without a good copy", () => {
    const now = new Date("2026-12-06T21:30:00Z");
    expect(
      problemText({ consecutiveFailures: 2, lastSuccessAtUtc: "2026-12-04T21:30:00Z", error: "NotConnected", message: null }, now),
    ).toBe("Backups have failed 2 times in a row. The last good copy is 2 days old.");
    expect(problemText({ consecutiveFailures: 0, lastSuccessAtUtc: null, error: null, message: null }, now)).toBe(
      "No backup has worked for more than 36 hours. There is no good copy yet.",
    );
  });

  it("moves the progress bar through the steps", () => {
    expect(progressPercent(progress({ step: "Snapshot" }), true)).toBe(2);
    expect(progressPercent(progress({ bytesDone: 50 }), true)).toBe(33);
    expect(progressPercent(progress({ bytesDone: 100 }), false)).toBe(95);
    expect(progressPercent(progress({ step: "Verify", bytesDone: 100 }), true)).toBe(97);
    expect(progressPercent(progress({ step: "Retention" }), true)).toBe(98);
  });

  it("estimates the space retention needs and shows the next run in the schedule's zone", () => {
    expect(spaceEstimate(1_000, 7, 4, 12)).toEqual({ copies: 23, bytes: 23_000 });
    expect(scheduledText("2026-12-04T21:30:00Z", "Asia/Colombo")).toMatch(/Dec.*5.*03:00 \(Asia\/Colombo\)$/);
    expect(zoneChoices("Mars/Base")).toEqual(expect.arrayContaining(["UTC", "Mars/Base"]));
  });

  it("opens the backup card from a backup notification", () => {
    const { options } = notificationFor({ title: "Backup failed", body: "…", tag: BACKUP_TAG });
    expect((options.data as { url: string }).url).toBe("/settings/admin#setting-backup-to-a-folder");
  });
});
