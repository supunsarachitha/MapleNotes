import type { ConfirmationStatus, CredentialProof, ProblemDetails } from "../types";
import { ApiError, isConfirmationRequired, isEnrolmentRequired } from "../apiError";
import { askToConfirm } from "../confirmation";
import { forgetWorkerReads, isSavedAnswer, noteApiResponse } from "../offline";
import { forgetCopy } from "../noteCopy";
import { isUnreachable, resetReach } from "../offlineReads";

/** Fired on `window` when a request is refused because the account must set up a second factor first. */
export const ENROLMENT_REQUIRED_EVENT = "maple:second-factor-required";

// State-changing requests must carry an antiforgery token (see AuthController on the server). Tokens are bound to
// the signed-in user, so a new one is fetched after signing in or out.
let antiforgery: { token: string; header: string } | null = null;

/**
 * How long a JSON request waits for an antiforgery token before it is sent without one. Offline on a network that
 * neither answers nor fails, the token never comes, and unlocking (prelogin, answered by the service worker from its
 * saved copy) would wait for ever. A server that is reached refuses the request without a token, and `request`
 * fetches one then (with no time limit) and retries.
 */
export const TOKEN_WAIT_MS = 5_000;

/** Fetches a new antiforgery token; with `timeoutMs`, gives up (an AbortError) when no answer came by then. */
export async function refreshAntiforgeryToken(timeoutMs?: number): Promise<{ token: string; header: string }> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/v1/auth/antiforgery", {
      credentials: "same-origin",
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) throw new ApiError(response.status, await readProblem(response));
    const body = (await response.json()) as { token: string; headerName: string };
    antiforgery = { token: body.token, header: body.headerName };
    return antiforgery;
  } finally {
    clearTimeout(timer);
  }
}

export async function antiforgeryHeaders(timeoutMs?: number): Promise<Record<string, string>> {
  const current = antiforgery ?? (await refreshAntiforgeryToken(timeoutMs));
  return { [current.header]: current.token };
}

async function readProblem(response: Response): Promise<ProblemDetails> {
  try {
    return (await response.json()) as ProblemDetails;
  } catch {
    return { status: response.status };
  }
}

/** Reads of the account's notes, tags and labels. */
const NOTE_READ = /^\/api\/v1\/(notes|tags|labels)(\/|\?|$)/;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** How long the app waits for the session's secret before it shows the unlock screen instead (lib/e2ee.ts). */
export const SESSION_KEY_WAIT_MS = 5_000;

/**
 * Sends a JSON request. A request refused because the session must confirm it is its owner (403
 * `confirmation_required`) asks the person once (lib/confirmation.ts) and is repeated after they confirm; pass
 * `askConfirmation = false` where the caller handles that itself.
 */
export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  retry = true,
  askConfirmation = true,
  timeoutMs?: number,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const raw = body instanceof Blob; // sent as it is, with its own type (an image, for example)
  if (body !== undefined) headers["Content-Type"] = raw ? body.type : "application/json";
  // `timeoutMs` covers the whole request, the antiforgery token included.
  const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;
  const left = () => (deadline === undefined ? undefined : Math.max(0, deadline - Date.now()));
  const unreachable = () => new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." });
  if (method !== "GET") {
    try {
      Object.assign(headers, await antiforgeryHeaders(Math.min(TOKEN_WAIT_MS, left() ?? TOKEN_WAIT_MS)));
    } catch {
      // Offline (the fetch failed, got no answer within TOKEN_WAIT_MS, or a proxy answered for the server, such as
      // Cloudflare's 530 with the tunnel down), the token cannot be fetched, but the service worker may still answer
      // from a saved copy (the password settings for unlocking). A server that is reached refuses the request without
      // one, and the retry below fetches it again, failing then with the real reason.
    }
  }

  // With `timeoutMs`, a request that has not been answered by then is cancelled and fails as unreachable: a network
  // that neither answers nor fails would otherwise keep the caller waiting for ever.
  if (left() === 0) throw unreachable();
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), left());
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      credentials: "same-origin",
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw unreachable();
  } finally {
    clearTimeout(timer);
  }
  noteApiResponse(response);
  // The server itself answered: saves stop being kept on the device without trying it (lib/offlineReads.ts).
  if (!isUnreachable(response.status) && !isSavedAnswer(response)) resetReach();
  // The session has ended: nothing of the account stays on the device (the service worker deletes its copies too).
  if (response.status === 401 && method === "GET") {
    void forgetCopy();
    // The note reads the worker used to see itself (before #245) tell it too. Only those: reads made while signed out
    // (the sign-in page) also get 401, and must not delete what a sign-in just saved for unlocking offline.
    if (NOTE_READ.test(path)) void forgetWorkerReads();
  }

  if (!response.ok) {
    const problem = await readProblem(response);
    // A stale token (for example after the session changed in another tab): refresh once and retry.
    if (response.status === 400 && method !== "GET" && retry && problem.title?.toLowerCase().includes("antiforgery")) {
      try {
        await refreshAntiforgeryToken(left());
      } catch (error) {
        if (deadline !== undefined && !(error instanceof ApiError)) throw unreachable(); // ran out of time
        throw error;
      }
      return request<T>(method, path, body, false, askConfirmation, left());
    }
    const error = new ApiError(response.status, problem);
    if (askConfirmation && isConfirmationRequired(error) && (await askToConfirm())) {
      // The person took their time to confirm: the request gets its whole time again.
      return request<T>(method, path, body, retry, false, timeoutMs);
    }
    // The server started requiring a second factor while the app was open: let the app fetch the account again and
    // show the set-up screen (App.tsx) instead of failing request by request.
    if (isEnrolmentRequired(error)) window.dispatchEvent(new Event(ENROLMENT_REQUIRED_EVENT));
    throw error;
  }

  // Some answers carry no body (204 No Content, 202 Accepted when a backup starts): nothing to read then.
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
}

/**
 * Confirms the session with a password proof the caller already has, before a request that carries the same proof:
 * the server wants both (a recent confirmation and the password for this change), and the person should not be asked
 * for the password twice. A wrong password fails here, with the same field error the change itself would give.
 */
export async function confirmWith(proof: CredentialProof): Promise<void> {
  await request<ConfirmationStatus>("POST", "/api/v1/auth/confirm", { proof }, true, false);
}

/** Sends multipart/form-data (file conversions), with the antiforgery token. */
export async function sendForm(method: "POST" | "PUT", path: string, form: FormData): Promise<void> {
  let response: Response;
  try {
    response = await fetch(path, { method, body: form, headers: await antiforgeryHeaders(), credentials: "same-origin" });
  } catch {
    throw new ApiError(0, { title: "Cannot reach the server. Check your connection and try again." });
  }
  if (!response.ok) throw new ApiError(response.status, await readProblem(response));
}

export function query(params: Record<string, string | number | string[] | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== "") search.append(key, String(item));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
