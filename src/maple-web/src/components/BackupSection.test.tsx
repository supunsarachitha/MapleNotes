import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { queryKeys } from "../lib/queries";
import type { AuthStatus, BackupRun, BackupStatus } from "../lib/types";
import { BackupBanner } from "./BackupBanner";
import { BackupSection } from "./BackupSection";
import { ToastProvider } from "./Toaster";

afterEach(() => vi.restoreAllMocks());

const FOLDER = { path: "/app/backup-target", connected: true, error: null, message: null, freeBytes: 1.4 * 1024 ** 4 };

const run = (id: string, changes: Partial<BackupRun> = {}): BackupRun => ({
  id,
  startedAtUtc: "2026-12-03T21:30:00Z",
  finishedAtUtc: "2026-12-03T21:32:41Z",
  trigger: "Scheduled",
  outcome: "Succeeded",
  bytes: 1.24 * 1024 ** 3,
  files: 1906,
  name: `maple-backup-a1b2c3-${id}.tar`,
  verified: true,
  error: null,
  message: null,
  warning: null,
  deleted: 0,
  keep: "Daily",
  ...changes,
});

const status = (changes: Partial<BackupStatus> = {}): BackupStatus => ({
  folder: FOLDER,
  settings: { timeOfDay: "03:00", timeZone: "Asia/Colombo", verifyAfterUpload: true },
  running: null,
  nextRunAtUtc: "2026-12-04T21:30:00Z",
  lastSuccess: run("1"),
  runs: [run("1")],
  copies: 1,
  copiesBytes: 1.24 * 1024 ** 3,
  problem: null,
  serverBytes: 1.2 * 1024 ** 3,
  keepDaily: 7,
  keepWeekly: 4,
  keepMonthly: 12,
  ...changes,
});

function renderSection(accountTimeZone = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BackupSection accountTimeZone={accountTimeZone} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return client;
}

describe("backup to a folder", () => {
  it("says it is not set up while MAPLE_BACKUP_DIR is unset", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(status({ folder: null, settings: null, lastSuccess: null, runs: [] }));
    renderSection();

    expect(await screen.findByText("Not set up")).toBeInTheDocument();
    expect(screen.getByText("MAPLE_BACKUP_DIR")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "How to set it up" })).toHaveAttribute("href", expect.stringContaining("docs/backups.md"));
    expect(screen.queryByRole("button", { name: "Check folder" })).not.toBeInTheDocument();
  });

  it("turns daily backups on at 03:00 in the account's time zone, or UTC when it is Automatic", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(status({ settings: null, lastSuccess: null, runs: [], copies: 0 }));
    const save = vi.spyOn(api.admin.backup, "save").mockResolvedValue({ timeOfDay: "03:00", timeZone: "UTC", verifyAfterUpload: true });
    renderSection("");

    await userEvent.click(await screen.findByRole("button", { name: "Turn on daily backups" }));

    expect(save).toHaveBeenCalledWith({ timeOfDay: "03:00", timeZone: "UTC", verifyAfterUpload: true });
    expect(screen.queryByRole("button", { name: "Back up now" })).not.toBeInTheDocument();
    expect(screen.getByText("Daily backups are off")).toBeInTheDocument();
  });

  it("uses the administrator's own zone and saves a changed time and read-back check", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(status({ settings: null, lastSuccess: null, runs: [] }));
    const save = vi
      .spyOn(api.admin.backup, "save")
      .mockResolvedValue({ timeOfDay: "04:30", timeZone: "Asia/Colombo", verifyAfterUpload: false });
    renderSection("Asia/Colombo");

    const time = await screen.findByLabelText("Back up daily at");
    await userEvent.clear(time);
    await userEvent.type(time, "04:30");
    expect(screen.getByLabelText("Time zone")).toHaveValue("Asia/Colombo");
    await userEvent.click(screen.getByRole("switch", { name: "Read back and check each copy" }));
    await userEvent.click(screen.getByRole("button", { name: "Turn on daily backups" }));

    expect(save).toHaveBeenCalledWith({ timeOfDay: "04:30", timeZone: "Asia/Colombo", verifyAfterUpload: false });
  });

  it("leads with the last good backup and lists recent ones with what keeps them", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(
      status({
        runs: [
          run("3", {
            warning: "Couldn't remove old backups: Maple Notes isn't allowed to delete files in the backup folder. Old copies are kept.",
          }),
          run("2", { outcome: "Failed", error: "NotConnected", message: "Backup folder not connected", bytes: 0, keep: null }),
          run("1", { keep: "Weekly", trigger: "Manual" }),
        ],
        lastSuccess: run("3"),
      }),
    );
    renderSection("Asia/Colombo");

    expect(await screen.findByText(/^Backed up /)).toBeInTheDocument();
    expect(screen.getByText(/took 2 min 41 s/)).toBeInTheDocument();
    expect(screen.getByText(/isn't allowed to delete files/)).toBeInTheDocument();
    expect(screen.getByText(/\(Asia\/Colombo\)$/)).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("/app/backup-target")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Recent backups" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Daily");
    expect(rows[1]).toHaveTextContent("Backup folder not connected");
    expect(rows[1]).toHaveTextContent("Failed");
    expect(rows[2]).toHaveTextContent("by hand");
    expect(rows[2]).toHaveTextContent("Weekly");
  });

  it("says in plain words when the folder is not connected", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(
      status({
        folder: {
          ...FOLDER,
          connected: false,
          error: "NotConnected",
          message:
            "Backup folder not connected: /app/backup-target isn't there. Check that the share is mounted at this path in the container.",
          freeBytes: null,
        },
      }),
    );
    renderSection();

    expect(await screen.findByText("Not connected")).toBeInTheDocument();
    expect(screen.getByText(/isn't there/)).toBeInTheDocument();
    expect(screen.getByText(/restart the container once the NAS is back/)).toBeInTheDocument();
  });

  it("checks the folder and shows what failed", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(status());
    const check = vi
      .spyOn(api.admin.backup, "check")
      .mockResolvedValueOnce({
        ok: true,
        error: null,
        message: "The folder works: wrote, read back and removed a test file in /app/backup-target.",
        location: "/app/backup-target",
        freeBytes: 2 * 1024 ** 4,
        warning: null,
      })
      .mockResolvedValueOnce({
        ok: false,
        error: "AccessDenied",
        message: "Maple Notes isn't allowed to write in /app/backup-target.",
        location: "/app/backup-target",
        freeBytes: null,
        warning: null,
      });
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Check folder" }));
    expect(await screen.findByText(/^The folder works/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check folder" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Check failed: not allowed to write");
    expect(alert).toHaveTextContent("uid=1654,gid=1654");
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("starts a backup, shows its progress and stops it", async () => {
    const running = status({
      running: {
        runId: "r",
        trigger: "Manual",
        startedAtUtc: new Date().toISOString(),
        step: "Files",
        bytesDone: 500,
        bytesTotal: 1000,
        filesDone: 900,
        filesTotal: 1906,
        databaseBytes: 41 * 1024 ** 2,
        stopRequested: false,
      },
    });
    vi.spyOn(api.admin.backup, "status").mockResolvedValueOnce(status()).mockResolvedValue(running);
    const start = vi.spyOn(api.admin.backup, "run").mockResolvedValue(undefined);
    const stop = vi.spyOn(api.admin.backup, "stop").mockResolvedValue(undefined);
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Back up now" }));
    expect(start).toHaveBeenCalled();
    expect(await screen.findByText("Backing up now…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Backup progress" })).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByText("900 of 1,906")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check folder" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalled();
  });

  it("explains a failing backup and asks before turning it off", async () => {
    vi.spyOn(api.admin.backup, "status").mockResolvedValue(
      status({
        problem: {
          consecutiveFailures: 3,
          lastSuccessAtUtc: new Date(Date.now() - 3 * 86_400_000).toISOString(),
          error: "NoSpace",
          message: "The backup folder /app/backup-target is full.",
        },
      }),
    );
    const off = vi.spyOn(api.admin.backup, "turnOff").mockResolvedValue(undefined);
    renderSection();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Backups have failed 3 times in a row. The last good copy is 3 days old.");
    expect(alert).toHaveTextContent("Last error: The backup folder /app/backup-target is full.");
    await userEvent.click(screen.getByRole("button", { name: "Turn off" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(off).toHaveBeenCalled());
  });
});

describe("backup banner", () => {
  function renderBanner(value: Partial<AuthStatus>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(queryKeys.status, { setupRequired: false, registrationOpen: false, user: null, ...value });
    render(
      <QueryClientProvider client={client}>
        <BackupBanner />
      </QueryClientProvider>,
    );
  }
  const problem = { consecutiveFailures: 0, lastSuccessAtUtc: null, error: null, message: null };

  it("shows administrators what is failing with a link to the card", () => {
    renderBanner({ user: { role: "Admin" } as AuthStatus["user"], backupProblem: problem });

    expect(screen.getByRole("alert")).toHaveTextContent("No backup has worked for more than 36 hours. There is no good copy yet.");
    expect(screen.getByRole("link", { name: "See what went wrong" })).toHaveAttribute("href", "/settings/admin#setting-backup-to-a-folder");
  });

  it("stays hidden without a problem and from members", () => {
    renderBanner({ user: { role: "User" } as AuthStatus["user"], backupProblem: problem });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
