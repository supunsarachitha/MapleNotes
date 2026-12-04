import { AlertTriangle } from "lucide-react";
import { problemText } from "../lib/backup";
import { useAuthStatus } from "../lib/queries";
import { Link } from "../lib/router";
import { settingAnchor } from "../lib/settingsSearch";

/** The backup card's address, for the banner and the push notification. */
export const BACKUP_SETTINGS_PATH = `/settings/admin#${settingAnchor("Backup to a folder")}`;

/**
 * Tells administrators, on every page, that the backup to the backup folder is failing: two failed runs in a row or
 * no good backup for 36 hours (the server decides, Features/Backup/BackupService.Problem).
 */
export function BackupBanner() {
  const status = useAuthStatus().data;
  const problem = status?.user?.role === "Admin" ? status.backupProblem : null;
  if (!problem) return null;
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
    >
      <p className="flex min-w-0 flex-1 basis-56 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{problemText(problem)}</span>
      </p>
      <Link href={BACKUP_SETTINGS_PATH} className="ml-auto inline-flex min-h-11 items-center font-medium underline underline-offset-2">
        See what went wrong
      </Link>
    </div>
  );
}
