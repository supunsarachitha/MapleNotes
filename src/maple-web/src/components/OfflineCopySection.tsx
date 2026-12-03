import { CloudDownload, TriangleAlert } from "lucide-react";
import { copyFetcher } from "../lib/api";
import { formatAbsolute, formatBytes, formatRelative } from "../lib/format";
import { refreshCopy, setCopySwitch, useCopyState } from "../lib/noteCopy";
import { useOffline } from "../lib/offline";
import { PreferenceSwitch } from "./PreferenceSections";
import { Button, Section } from "./ui";

/**
 * Settings → Notes & files → Offline: this device's switch for keeping every note (lib/noteCopy.ts), with when the
 * copy was last updated, how many notes it holds, roughly how much space it takes, and an Update now button.
 */
export function OfflineCopySection() {
  const copy = useCopyState();
  const offline = useOffline();

  return (
    <Section title="Offline">
      <PreferenceSwitch
        label="Keep all notes on this device"
        description={
          copy.available ? (
            "Downloads every note, todo list, quick note, habit and budget and keeps them up to date, so you can read and search all of them without a connection. Text only: pictures, files, the archive and the trash stay on the server. Applies to this device only."
          ) : (
            <>
              Only for sessions started with <strong>Keep me signed in</strong>. To use it on this device, sign out and sign in again with
              it ticked.
            </>
          )
        }
        checked={copy.available && copy.active}
        disabled={!copy.available}
        onChange={(on) => void setCopySwitch(on).then(() => (on ? refreshCopy(copyFetcher, { force: true }) : undefined))}
      />
      {copy.available && copy.active && (
        <div className="mt-3 rounded-xl bg-stone-50 p-3 text-sm dark:bg-stone-950/60">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
            <dt className="text-stone-600 dark:text-stone-300">Last updated</dt>
            <dd className="min-w-0 font-medium">
              {copy.updatedAt ? (
                <time dateTime={copy.updatedAt} title={formatAbsolute(copy.updatedAt)}>
                  {formatRelative(copy.updatedAt)}
                </time>
              ) : copy.refreshing ? (
                "Downloading…"
              ) : (
                "Not yet"
              )}
            </dd>
            <dt className="text-stone-600 dark:text-stone-300">Notes kept</dt>
            <dd className="min-w-0 font-medium">{copy.count.toLocaleString()}</dd>
            <dt className="text-stone-600 dark:text-stone-300">Space used</dt>
            <dd className="min-w-0 font-medium">about {formatBytes(copy.bytes)}</dd>
          </dl>
          {copy.problem === "quota" && (
            <p role="alert" className="mt-3 flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                This device ran out of room for your notes, so some are not kept. Free up some space on it, or turn this off to delete the
                copy.
              </span>
            </p>
          )}
          {copy.problem === "failed" && !offline && (
            <p className="mt-3 text-stone-600 dark:text-stone-300">The last update did not finish. It is tried again automatically.</p>
          )}
          {copy.persisted === false && (
            <p className="mt-3 text-stone-600 dark:text-stone-300">
              Your browser may delete the copy when the device runs low on space; it is downloaded again next time you are online.
            </p>
          )}
          <Button
            variant="secondary"
            className="mt-3 min-h-11"
            disabled={copy.refreshing || offline}
            onClick={() => void refreshCopy(copyFetcher, { force: true })}
          >
            <CloudDownload className="size-4" aria-hidden="true" />
            {copy.refreshing ? "Updating…" : "Update now"}
          </Button>
        </div>
      )}
    </Section>
  );
}
