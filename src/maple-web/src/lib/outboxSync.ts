import { useEffect } from "react";
import { useToast } from "../components/Toaster";
import { onSyncRequest, outboxSender, syncNow } from "./api";
import { sendPendingChanges, usePendingCount } from "./outbox";
import { useInvalidateNotes } from "./queries";

/** How often the app tries again while changes are waiting and nothing else prompted it. */
const RETRY_MS = 30_000;

/**
 * Sends the changes kept on this device (lib/outbox.ts) while the app is open and the account's notes can be read:
 * at once, after every save, when the browser comes back online or the app is shown or focused again, and every half
 * minute while changes are waiting. The lists are refreshed afterwards, and the person is told when an edit had to be
 * saved as a separate note, could not be saved, or waits for room in the account.
 */
export function useOutboxSync(enabled: boolean): void {
  // Only whether anything is waiting matters here, not how much.
  const waiting = usePendingCount() > 0;
  const invalidate = useInvalidateNotes();
  const toast = useToast();

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let toldFull = false;
    const run = () =>
      sendPendingChanges(outboxSender)
        .then((result) => {
          if (stopped) return;
          if (result.sent > 0 || result.copies > 0) void invalidate();
          if (result.copies > 0) {
            toast.info(
              result.copies === 1
                ? "A note you edited was changed elsewhere meanwhile. Your version was saved as a separate note."
                : `${result.copies} notes you edited were changed elsewhere meanwhile. Your versions were saved as separate notes.`,
            );
          }
          for (const message of result.failed) toast.error(`A change could not be saved: ${message}`);
          // Told once, not every half minute while the changes wait for room.
          if (result.full && !toldFull)
            toast.error("Your storage is full. Changes stay on this device, not saved yet, until there is room.");
          toldFull = result.full === true;
        })
        .catch(() => undefined);
    const prompt = () => void run();
    const onVisible = () => document.visibilityState === "visible" && prompt();
    prompt();
    onSyncRequest(run);
    window.addEventListener("online", prompt);
    window.addEventListener("focus", prompt);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      onSyncRequest(null);
      window.removeEventListener("online", prompt);
      window.removeEventListener("focus", prompt);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Registered once: a round that empties the outbox must still refresh the lists when it ends.
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !waiting) return;
    const timer = window.setInterval(() => void syncNow(), RETRY_MS);
    return () => window.clearInterval(timer);
  }, [enabled, waiting]);
}
