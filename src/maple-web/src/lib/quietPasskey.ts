import { ApiError } from "./apiError";
import { PasskeyCancelled, PasskeyUnavailable } from "./passkeys";

/** Quiet requests that fail without a real prompt are tried again at most this many times. */
export const QUIET_MAX_FAILURES = 3;
/** Back-off before the first retry after a failure; it doubles each time. */
export const QUIET_FIRST_DELAY_MS = 2_000;
/** A cancel after at least this long is a prompt that timed out (or was closed), not a request that failed at once. */
export const QUIET_PROMPT_MS = 10_000;
/** Pause before restarting the quiet request after a real prompt ended. */
export const QUIET_RESTART_MS = 1_000;

/**
 * Whether the sign-in page should start the quiet (autofill) passkey request on this host. WebAuthn refuses IP
 * addresses as the site's identity, so there the request fails at once and only wastes requests; the password form and
 * the passkey button (which explains why) keep working.
 */
export function quietPasskeyHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host.includes(":")) return false; // IPv6 literal
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/**
 * What to do after the quiet passkey request ended without signing in: wait `delayMs` and start it again (with the new
 * failure count), or give up (`null`). A prompt that ran for a while and was cancelled or timed out restarts after a
 * short pause; anything that ended at once counts as a failure and backs off, up to `QUIET_MAX_FAILURES`. The server's
 * rate limit (429) and errors that cannot go away by themselves (wrong address, unsupported device) stop it at once.
 */
export function quietRetry(caught: unknown, failures: number, elapsedMs: number): { delayMs: number; failures: number } | null {
  if (caught instanceof ApiError && caught.status === 429) return null;
  if (caught instanceof PasskeyUnavailable) return null;
  if (caught instanceof PasskeyCancelled && elapsedMs >= QUIET_PROMPT_MS) return { delayMs: QUIET_RESTART_MS, failures };
  const next = failures + 1;
  if (next > QUIET_MAX_FAILURES) return null;
  return { delayMs: QUIET_FIRST_DELAY_MS * 2 ** (next - 1), failures: next };
}
