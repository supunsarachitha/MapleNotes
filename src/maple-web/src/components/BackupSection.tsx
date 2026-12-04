import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Circle, FolderSync, KeyRound, LoaderCircle, XCircle } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import {
  BACKUP_DOCS_URL,
  backupDefaults,
  durationText,
  errorAdvice,
  extraAdvice,
  problemText,
  progressPercent,
  runDateText,
  scheduledText,
  spaceEstimate,
  STEPS,
  zoneChoices,
} from "../lib/backup";
import { chosenTimeZone } from "../lib/dates";
import { formatAbsolute, formatBytes, formatRelative } from "../lib/format";
import { queryKeys } from "../lib/queries";
import { settingAnchor } from "../lib/settingsSearch";
import type { BackupCheck, BackupFolder, BackupProgress, BackupRun, BackupSettings, BackupStatus } from "../lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./Toaster";
import { Button, cn, Section, Switch } from "./ui";

/* Settings → Administration → Backup to a folder: the nightly copy of the whole server to MAPLE_BACKUP_DIR. */

const RUNS_SHOWN = 5;

const box = "rounded-xl border p-3 text-sm";
const okBox = "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200";
const warnBox = "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200";
const badBox = "border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200";
const muted = "text-stone-500 dark:text-stone-400";

/** The card. It polls every 2 seconds while a backup runs. */
export function BackupSection({ accountTimeZone }: { accountTimeZone: string }) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: queryKeys.backup,
    queryFn: api.admin.backup.status,
    refetchInterval: (query) => (query.state.data?.running ? 2_000 : false),
  });
  const running = status.data?.running ?? null;
  // When a run ends, the failure banner (from the status reply) may change too.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) void queryClient.invalidateQueries({ queryKey: queryKeys.status });
    wasRunning.current = running !== null;
  }, [running, queryClient]);

  return (
    <Section
      id={settingAnchor("Backup to a folder")}
      title="Backup to a folder"
      description="Every night, a copy of this whole server goes to a folder on your NAS or another computer."
    >
      {status.isError ? (
        <p className="text-sm text-red-700 dark:text-red-400">Could not load the backup status. Reload the page to try again.</p>
      ) : !status.data ? (
        <p className={cn("text-sm", muted)}>Loading…</p>
      ) : !status.data.folder ? (
        <NotSetUp />
      ) : (
        <BackupBody status={status.data} folder={status.data.folder} accountTimeZone={accountTimeZone} />
      )}
    </Section>
  );
}

/** MAPLE_BACKUP_DIR is not set: what the feature does and who sets it up. */
function NotSetUp() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className={cn(box, "border-stone-200 bg-stone-50 dark:border-stone-800 dark:bg-stone-800/60")}>
        <p className="font-medium">Not set up</p>
        <p className="mt-1 text-stone-600 dark:text-stone-300">
          Whoever runs this server mounts a folder into the container, usually a share on a NAS, and sets{" "}
          <code className="rounded bg-stone-200/70 px-1 dark:bg-stone-700/70">MAPLE_BACKUP_DIR</code> to it. The backup can then be turned
          on here.
        </p>
        <a
          href={BACKUP_DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex min-h-11 items-center font-medium text-maple-700 underline underline-offset-2 dark:text-maple-400"
        >
          How to set it up
        </a>
      </div>
      <MasterKeyNote />
    </div>
  );
}

function MasterKeyNote() {
  return (
    <p className={cn("flex items-start gap-2 text-xs", muted)}>
      <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>The master key is never copied. Without it a backup can't be opened, so keep it in your password manager.</span>
    </p>
  );
}

function BackupBody({ status, folder, accountTimeZone }: { status: BackupStatus; folder: BackupFolder; accountTimeZone: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [check, setCheck] = useState<BackupCheck | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.backup });
  const runCheck = useMutation({
    mutationFn: api.admin.backup.check,
    onMutate: () => setCheck(null),
    onSuccess: (result) => {
      setCheck(result);
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not check the folder."),
  });
  const run = useMutation({
    mutationFn: api.admin.backup.run,
    onSuccess: refresh,
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not start the backup.");
      refresh();
    },
  });
  const stop = useMutation({ mutationFn: api.admin.backup.stop, onSettled: refresh });
  const settings = status.settings;
  const running = status.running;

  return (
    <div className="flex flex-col gap-4">
      {status.problem && !running && <ProblemBox status={status} folder={folder} />}
      <FolderBox folder={folder} />
      {check && <CheckResult check={check} />}
      {running && <RunningBox progress={running} verify={settings?.verifyAfterUpload ?? true} />}
      {settings && !running && <LastBackup status={status} settings={settings} />}

      <div id={settingAnchor("Back up now")} className="flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:flex-1 [&>button]:basis-36">
        <Button variant="secondary" busy={runCheck.isPending} onClick={() => runCheck.mutate()} disabled={running !== null}>
          <FolderSync className="size-4" aria-hidden="true" />
          Check folder
        </Button>
        {settings &&
          (running ? (
            <Button variant="danger" busy={stop.isPending || running.stopRequested} onClick={() => stop.mutate()}>
              {running.stopRequested ? "Stopping…" : "Stop"}
            </Button>
          ) : (
            <Button busy={run.isPending} onClick={() => run.mutate()}>
              Back up now
            </Button>
          ))}
      </div>

      <ScheduleForm
        key={settings ? `${settings.timeOfDay} ${settings.timeZone} ${settings.verifyAfterUpload}` : "off"}
        saved={settings}
        accountTimeZone={accountTimeZone}
        status={status}
      />

      {status.runs.length > 0 && <RecentBackups runs={status.runs} />}
      <MasterKeyNote />
    </div>
  );
}

/** Where backups go, whether that folder is there, and the space left. */
function FolderBox({ folder }: { folder: BackupFolder }) {
  return (
    <div className={cn(box, "border-stone-200 dark:border-stone-800")}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-medium">Backup folder</p>
        {folder.connected ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-4" aria-hidden="true" /> Connected
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
            <XCircle className="size-4" aria-hidden="true" /> Not connected
          </span>
        )}
      </div>
      <p className="mt-1 break-all font-mono text-xs text-stone-700 dark:text-stone-200">{folder.path}</p>
      {folder.connected ? (
        folder.freeBytes !== null && <p className={cn("mt-1 text-xs", muted)}>{formatBytes(folder.freeBytes)} free</p>
      ) : (
        <div className="mt-2 text-red-800 dark:text-red-300">
          <p className="break-words">{folder.message}</p>
          <p className="mt-1 text-xs">{errorAdvice(folder.error).advice}</p>
        </div>
      )}
    </div>
  );
}

function CheckResult({ check }: { check: BackupCheck }) {
  if (check.ok) {
    return (
      <div role="status" className={cn(box, check.warning ? warnBox : okBox)}>
        <p className="flex items-start gap-2 font-medium">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{check.message}</span>
        </p>
        {check.freeBytes !== null && <p className="mt-1 text-xs">{formatBytes(check.freeBytes)} free</p>}
        {check.warning && <p className="mt-1">{check.warning}</p>}
      </div>
    );
  }
  const { title, advice } = errorAdvice(check.error);
  return (
    <div role="alert" className={cn(box, badBox)}>
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Check failed: {title.toLowerCase()}</span>
      </p>
      <p className="mt-1 break-words">{check.message}</p>
      {extraAdvice(check.error, check.message) && <p className="mt-1 text-xs">{advice}</p>}
    </div>
  );
}

/**
 * Backups are failing: the same words as the banner, plus the latest reason and what to do. While the folder is not
 * connected, the folder box below already says why, so it is not repeated here.
 */
function ProblemBox({ status, folder }: { status: BackupStatus; folder: BackupFolder }) {
  const problem = status.problem!;
  const advice = extraAdvice(problem.error, problem.message);
  const repeated = !folder.connected && problem.error === "NotConnected";
  return (
    <div role="alert" className={cn(box, badBox)}>
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{problemText(problem)}</span>
      </p>
      {repeated ? (
        <p className="mt-1">The backup folder below is not connected.</p>
      ) : (
        <>
          {problem.message && <p className="mt-1 break-words">Last error: {problem.message}</p>}
          {problem.error && advice && <p className="mt-1 text-xs">{advice}</p>}
        </>
      )}
    </div>
  );
}

function RunningBox({ progress, verify }: { progress: BackupProgress; verify: boolean }) {
  const percent = progressPercent(progress, verify);
  const current = STEPS.findIndex((s) => s.step === progress.step);
  const steps = STEPS.filter((s) => s.step !== "Verify" || verify);
  return (
    <div className={cn(box, "border-maple-500/40 bg-maple-50 dark:border-maple-600/40 dark:bg-maple-600/15")}>
      <p className="font-medium">{progress.stopRequested ? "Stopping the backup…" : "Backing up now…"}</p>
      <p className={cn("mt-0.5 text-xs", muted)}>
        Started {formatRelative(progress.startedAtUtc)} · {percent}%
      </p>
      <div
        role="progressbar"
        aria-label="Backup progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"
      >
        <div className="h-full rounded-full bg-maple-600 transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <ol className="mt-3 flex flex-col gap-1.5">
        {steps.map((s) => {
          const index = STEPS.findIndex((x) => x.step === s.step);
          const done = index < current;
          const now = index === current;
          return (
            <li key={s.step} className={cn("flex items-center gap-2", !done && !now && muted)}>
              {done ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : now ? (
                <LoaderCircle className="size-4 shrink-0 animate-spin text-maple-600" aria-hidden="true" />
              ) : (
                <Circle className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">{s.label}</span>
              {s.step === "Snapshot" && progress.databaseBytes > 0 && (
                <span className={cn("text-xs", muted)}>{formatBytes(progress.databaseBytes)}</span>
              )}
              {s.step === "Files" && progress.filesTotal > 0 && (
                <span className={cn("whitespace-nowrap text-xs", muted)}>
                  {Math.min(progress.filesDone, progress.filesTotal).toLocaleString()} of {progress.filesTotal.toLocaleString()}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className={cn("mt-3 text-xs", muted)}>You can leave this page; the backup carries on.</p>
    </div>
  );
}

/** The outcome first: when the last good backup was made, then the next run and what the folder holds. */
function LastBackup({ status, settings }: { status: BackupStatus; settings: BackupSettings }) {
  const last = status.lastSuccess;
  const latest = status.runs[0];
  return (
    <div className={cn(box, "border-stone-200 dark:border-stone-800")}>
      {last ? (
        <>
          <p className="text-base font-semibold">Backed up {formatRelative(last.finishedAtUtc)}</p>
          <p className={cn("mt-0.5 text-xs", muted)}>
            <span className="whitespace-nowrap">{formatAbsolute(last.startedAtUtc)}</span> ·{" "}
            <span className="whitespace-nowrap">{formatBytes(last.bytes)}</span> ·{" "}
            <span className="whitespace-nowrap">took {durationText(last.startedAtUtc, last.finishedAtUtc)}</span>
            {last.verified && <span className="whitespace-nowrap"> · checked</span>}
          </p>
        </>
      ) : (
        <p className="text-base font-semibold">No backup yet</p>
      )}
      {latest?.outcome === "Failed" && !status.problem && (
        <p className="mt-2 break-words text-red-800 dark:text-red-300">
          The last backup failed: {latest.message} {errorAdvice(latest.error).advice}
        </p>
      )}
      {latest?.outcome === "Succeeded" && latest.warning && (
        <p className={cn("mt-2 rounded-lg px-2 py-1.5", warnBox)}>
          <AlertTriangle className="mr-1 inline size-4 align-[-3px]" aria-hidden="true" />
          {latest.warning}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        <dt className={muted}>Next backup</dt>
        <dd>{status.nextRunAtUtc ? scheduledText(status.nextRunAtUtc, settings.timeZone) : "—"}</dd>
        <dt className={muted}>In the folder</dt>
        <dd>
          {status.copies === 1 ? "1 copy" : `${status.copies} copies`} · {formatBytes(status.copiesBytes)}
        </dd>
        <dt className={muted}>Keeps</dt>
        <dd>
          {status.keepDaily} daily, {status.keepWeekly} weekly, {status.keepMonthly} monthly
        </dd>
      </dl>
    </div>
  );
}

/** Turns the daily backup on, or changes its time, zone and read-back check; turns it off. */
function ScheduleForm({ saved, accountTimeZone, status }: { saved: BackupSettings | null; accountTimeZone: string; status: BackupStatus }) {
  const id = useId();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<BackupSettings>(() => saved ?? backupDefaults(accountTimeZone));
  const [confirmOff, setConfirmOff] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.backup });
    void queryClient.invalidateQueries({ queryKey: queryKeys.status });
  };
  const save = useMutation({
    mutationFn: (settings: BackupSettings) => api.admin.backup.save(settings),
    onSuccess: () => {
      toast.info(saved ? "Backup settings saved." : "Daily backups are on.");
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not save the backup settings."),
  });
  const turnOff = useMutation({
    mutationFn: api.admin.backup.turnOff,
    onSuccess: () => {
      setConfirmOff(false);
      toast.info("Daily backups are off. Copies already in the folder were kept.");
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not turn the backup off."),
  });
  const changed =
    !saved ||
    saved.timeOfDay !== draft.timeOfDay ||
    saved.timeZone !== draft.timeZone ||
    saved.verifyAfterUpload !== draft.verifyAfterUpload;
  const estimate = spaceEstimate(status.serverBytes, status.keepDaily, status.keepWeekly, status.keepMonthly);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(draft);
  }

  return (
    <form onSubmit={submit} className={cn(box, "flex flex-col gap-3 border-stone-200 dark:border-stone-800")}>
      <p className="font-medium">{saved ? "Schedule" : "Daily backups are off"}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-time`} className="text-sm font-medium text-stone-700 dark:text-stone-200">
            Back up daily at
          </label>
          <input
            id={`${id}-time`}
            type="time"
            required
            value={draft.timeOfDay}
            onChange={(event) => setDraft({ ...draft, timeOfDay: event.target.value })}
            className="h-11 rounded-xl border border-stone-300 bg-white px-3 text-base dark:border-stone-700 dark:bg-stone-950"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-zone`} className="text-sm font-medium text-stone-700 dark:text-stone-200">
            Time zone
          </label>
          <select
            id={`${id}-zone`}
            value={draft.timeZone}
            onChange={(event) => setDraft({ ...draft, timeZone: event.target.value })}
            className="h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base dark:border-stone-700 dark:bg-stone-950"
          >
            {zoneChoices(draft.timeZone).map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className={cn("text-xs", muted)}>A backup missed while the server was off runs once when it starts again.</p>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm font-medium">Read back and check each copy</span>
          <span className={cn("block text-xs", muted)}>Reads the copy from the folder and compares it with what was written.</span>
        </span>
        <Switch
          label="Read back and check each copy"
          checked={draft.verifyAfterUpload}
          onCheckedChange={(checked) => setDraft({ ...draft, verifyAfterUpload: checked })}
        />
      </label>
      <p className={cn("text-xs", muted)}>
        Keeps {status.keepDaily} daily, {status.keepWeekly} weekly and {status.keepMonthly} monthly copies, so the folder needs room for
        about {estimate.copies} copies ({formatBytes(status.serverBytes)} each today: about {formatBytes(estimate.bytes)}). Only files Maple
        Notes wrote are ever deleted.
      </p>
      <div className="flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:flex-1 [&>button]:basis-36">
        {saved && (
          <Button variant="ghost" onClick={() => setConfirmOff(true)}>
            Turn off
          </Button>
        )}
        <Button type="submit" busy={save.isPending} disabled={!changed}>
          {saved ? "Save" : "Turn on daily backups"}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        title="Turn off daily backups?"
        description="Nothing more is written to the folder. Copies already there are kept."
        confirmLabel="Turn off"
        busy={turnOff.isPending}
        onConfirm={() => turnOff.mutate()}
      />
    </form>
  );
}

function RecentBackups({ runs }: { runs: BackupRun[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? runs : runs.slice(0, RUNS_SHOWN);
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Recent backups</h3>
      <ul
        aria-label="Recent backups"
        className="divide-y divide-stone-200 rounded-xl border border-stone-200 dark:divide-stone-800 dark:border-stone-800"
      >
        {shown.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium" title={formatAbsolute(r.startedAtUtc)}>
                {runDateText(r.startedAtUtc, chosenTimeZone())}
              </p>
              <p className={cn("text-xs", r.outcome === "Failed" ? "text-red-700 dark:text-red-400" : muted)}>
                {r.outcome === "Succeeded" ? (
                  <>
                    <span className="whitespace-nowrap">{formatBytes(r.bytes)}</span> ·{" "}
                    <span className="whitespace-nowrap">{durationText(r.startedAtUtc, r.finishedAtUtc)}</span>
                    {r.trigger !== "Scheduled" && (
                      <span className="whitespace-nowrap"> · {r.trigger === "Manual" ? "by hand" : "caught up"}</span>
                    )}
                  </>
                ) : r.outcome === "Stopped" ? (
                  (r.message ?? "Stopped")
                ) : (
                  errorAdvice(r.error).title
                )}
              </p>
            </div>
            <RunBadge run={r} />
          </li>
        ))}
      </ul>
      {runs.length > RUNS_SHOWN && (
        <Button variant="ghost" className="mt-1 min-h-11" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${runs.length}`}
        </Button>
      )}
    </div>
  );
}

function RunBadge({ run }: { run: BackupRun }) {
  const chip = "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium";
  if (run.outcome === "Failed")
    return <span className={cn(chip, "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300")}>Failed</span>;
  if (run.outcome === "Stopped")
    return <span className={cn(chip, "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300")}>Stopped</span>;
  return (
    <span className={cn(chip, "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300")}>{run.keep ?? "Removed"}</span>
  );
}
