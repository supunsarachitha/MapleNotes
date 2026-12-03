import { useEffect } from "react";
import { copyFetcher } from "./api";
import { onCopyChange, refreshCopy, REFRESH_EVERY_MS, useCopyState } from "./noteCopy";

/** How long after the app's own change the copy is refreshed, so a burst of edits costs one refresh. */
export const AFTER_CHANGE_MS = 2_000;

/**
 * Keeps the copy of every note on this device up to date (lib/noteCopy.ts) while the app is open: when it starts,
 * when the browser comes back online, when it is shown again, shortly after the app's own changes, and every
 * REFRESH_EVERY_MS while shown. Automatic refreshes are throttled (REFRESH_THROTTLE_MS); each costs one small request
 * when nothing changed.
 */
export function useNoteCopySync(enabled: boolean): void {
  const { active } = useCopyState();
  useEffect(() => {
    if (!enabled || !active) return;
    let timer: number | undefined;
    const run = (force = false) => void refreshCopy(copyFetcher, { force });
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => run(true), AFTER_CHANGE_MS);
    };
    const onOnline = () => run(true);
    const onVisible = () => document.visibilityState === "visible" && run();
    const every = window.setInterval(() => document.visibilityState !== "hidden" && run(), REFRESH_EVERY_MS);
    run();
    onCopyChange(soon);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      onCopyChange(null);
      window.clearTimeout(timer);
      window.clearInterval(every);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, active]);
}
