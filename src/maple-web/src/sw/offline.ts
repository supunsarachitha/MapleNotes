// Offline reading (docs/architecture.md, "Offline reading"). The service worker keeps two things for when the server
// cannot be reached:
//
// - The app itself: the page, its scripts, styles and icons, saved when the worker installs and replaced by each new
//   version, so the app opens without a connection.
// - What starting the app needs: the sign-in status and the account's encryption settings, exactly as the server sent
//   them, and for end-to-end accounts what unlocking needs (the password settings and the wrapped key), so the
//   password still opens the notes offline.
//
// The notes themselves are not kept here: the page keeps a copy of every note in IndexedDB (lib/noteCopy.ts), and
// offline reads come only from that copy. Workers before #245 also kept the note lists, tags and labels last read; a
// new worker deletes those when it activates (`dropSavedNoteReads`).
//
// Reads always go to the server first; a saved copy is used when the request fails, takes longer than NETWORK_WAIT_MS
// (a network that neither answers nor fails: a VPN or private DNS with no way out, Wi-Fi without internet), or a proxy
// answers for the server (a tunnel's 5xx page, a redirect to a sign-in page elsewhere). Copies are kept only while
// the server says the session was started with "keep me signed in", and only for that account: a status without it,
// another account, a change of encryption mode, a 401 or a sign-out deletes them all. Kept free of worker globals so
// tests can drive it.

export const DATA_CACHE = "maple-offline-data";
export const SHELL_CACHE_PREFIX = "maple-app-";

/** Set on a response answered from a saved copy, so the page can say it is showing one. */
export const OFFLINE_HEADER = "X-Maple-Offline";

/** How long a request that has a saved copy may take before the saved copy answers instead. */
export const NETWORK_WAIT_MS = 3_500;

/**
 * After a request ran out of time, how long requests that have a saved copy are answered from it straight away. Each
 * would otherwise wait NETWORK_WAIT_MS in turn, and starting the app makes several in a row. Afterwards the next
 * request tries the server again, so its answers return by themselves once it can be reached.
 */
export const UNREACHABLE_MS = 15_000;

/**
 * Added to a page address to open it from the server, past this worker ("Sign in again" in the offline notice): a
 * sign-in page in front of the server (Cloudflare Access) that has expired can then be renewed, as its redirect would
 * otherwise be answered with the saved app. The page removes it from the address again (lib/offline.ts).
 */
export const ONLINE_PARAM = "maple-online";

const OWNER_KEY = "/__maple-offline/owner";
const PRELOGIN_KEY = "/__maple-offline/prelogin";
const STATUS_KEY = "/api/v1/auth/status";

/**
 * Reads worth keeping: what starting and unlocking the app needs. Anything else under /api/v1 (notes, files, the
 * session's secret, administration) is never kept.
 */
const SAVED_READS = ["/api/v1/account/e2ee", "/api/v1/account/encryption"];

/** Reads that workers before #245 kept (note lists, single notes, tags, labels); deleted when this one activates. */
const OLD_NOTE_READS = ["/api/v1/notes", "/api/v1/tags", "/api/v1/labels"];

/** Requests after which nothing may stay on the device. */
/** The session's secret: never kept, but failed at once while the server cannot be reached (end-to-end start-up). */
const SESSION_KEY = "/api/v1/auth/session-key";

const SIGN_OUTS = ["POST /api/v1/auth/logout", "POST /api/v1/auth/sign-out-everywhere", "DELETE /api/v1/account"];

export interface OfflineDeps {
  /** The app's origin, which relative paths resolve against. */
  origin: string;
  caches: Pick<CacheStorage, "open" | "delete" | "keys">;
  fetch: (request: Request, init?: { signal?: AbortSignal }) => Promise<Response>;
  /** Until when (`Date.now()`) the server counts as unreachable, after a request ran out of time. */
  reach?: { unreachableUntil: number };
  /** Deletes the page's copy of every note (lib/noteCopy.ts), whenever the saved reads are deleted. */
  forgetNoteCopy?: () => Promise<void>;
}

/** The page's copy of every note (COPY_DB in lib/noteCopy.ts), an IndexedDB database the worker deletes with its own. */
export const NOTE_COPY_DB = "maple-notes-copy";

/**
 * Answers from a proxy rather than the app's server: bad gateway, unavailable, gateway timeout, Cloudflare's 520-530
 * (530 = tunnel down), or a redirect away from the app (a sign-in page such as Cloudflare Access). Navigations see
 * every redirect as opaque; the app's server never redirects a page, so any redirect there is a proxy's.
 */
export function isProxyFailure(response: Response, origin: string): boolean {
  const { status } = response;
  if (status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530)) return true;
  if (response.type === "opaqueredirect") return true;
  return response.redirected && response.url !== "" && new URL(response.url).origin !== origin;
}

/**
 * The network's answer to `request`, or null when the saved copy should answer instead. With no saved copy
 * (`hasSaved` false) it waits as long as the network takes and passes on whatever comes back, as before. With one, it
 * gives up after NETWORK_WAIT_MS (and cancels the request, which frees its connection), also when a proxy answered
 * for the server, and straight away while a recent request ran out of time.
 */
async function fromNetwork(request: Request, deps: OfflineDeps, hasSaved: boolean): Promise<Response | null> {
  if (!hasSaved) {
    try {
      return await deps.fetch(request);
    } catch {
      return null;
    }
  }
  if (deps.reach && Date.now() < deps.reach.unreachableUntil) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), NETWORK_WAIT_MS);
  });
  try {
    const answer = await Promise.race([deps.fetch(request, { signal: controller.signal }), late]);
    if (answer === "late") {
      controller.abort();
      if (deps.reach) deps.reach.unreachableUntil = Date.now() + UNREACHABLE_MS;
      return null;
    }
    return isProxyFailure(answer, deps.origin) ? null : answer;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The account the saved reads belong to. */
interface Owner {
  userId: string;
  username: string;
  mode: string;
}

type ApiKind = "status" | "read" | "prelogin" | "sign-out" | "session-key";

/** What the worker does with a request to the API, or null to leave it alone. */
export function apiKind(request: Request, origin: string): ApiKind | null {
  const url = new URL(request.url);
  if (url.origin !== origin || !url.pathname.startsWith("/api/v1/")) return null;
  const path = url.pathname;
  if (SIGN_OUTS.includes(`${request.method} ${path}`)) return "sign-out";
  if (request.method === "POST" && path === "/api/v1/auth/prelogin") return "prelogin";
  if (request.method !== "GET") return null;
  if (path === "/api/v1/auth/status") return "status";
  if (path === SESSION_KEY) return "session-key";
  return SAVED_READS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ? "read" : null;
}

async function readOwner(cache: Cache): Promise<Owner | null> {
  const saved = await cache.match(OWNER_KEY);
  if (!saved) return null;
  try {
    return (await saved.json()) as Owner;
  } catch {
    return null;
  }
}

const sameOwner = (a: Owner | null, b: Owner | null) =>
  a !== null && b !== null && a.userId === b.userId && a.username === b.username && a.mode === b.mode;

/** Deletes every saved read and the owner with them, and the page's copy of every note. */
export async function forgetSavedReads(deps: OfflineDeps): Promise<void> {
  await Promise.all([deps.caches.delete(DATA_CACHE), deps.forgetNoteCopy?.()]);
}

/** A saved response, marked as such; the body and headers are the server's. */
function fromSaved(saved: Response): Response {
  const headers = new Headers(saved.headers);
  headers.set(OFFLINE_HEADER, "1");
  return new Response(saved.body, { status: saved.status, statusText: saved.statusText, headers });
}

/** Saves a read for the owner it was requested for, unless the owner changed while it was on its way. */
async function save(deps: OfflineDeps, owner: Owner, key: string, response: Response): Promise<void> {
  // Opened again rather than reused: a sign-out while the request was on its way deletes the cache it was read from.
  const cache = await deps.caches.open(DATA_CACHE);
  if (!sameOwner(owner, await readOwner(cache))) return;
  await cache.put(key, response);
}

/**
 * Deletes the note lists, notes, tags and labels that workers before #245 saved, keeping what starting and unlocking
 * the app needs (the status, the owner, the password settings, the encryption settings). Offline, the notes come from
 * the page's copy of every note, which this worker leaves alone. Run when the worker activates.
 */
export async function dropSavedNoteReads(deps: Pick<OfflineDeps, "caches">): Promise<void> {
  if (!(await deps.caches.keys()).includes(DATA_CACHE)) return;
  const cache = await deps.caches.open(DATA_CACHE);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (OLD_NOTE_READS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) await cache.delete(request);
  }
}

async function handleStatus(request: Request, deps: OfflineDeps): Promise<Response> {
  const cache = await deps.caches.open(DATA_CACHE);
  const owner = await readOwner(cache);
  const saved = owner ? await cache.match(STATUS_KEY) : undefined;
  const response = await fromNetwork(request, deps, saved !== undefined);
  if (!response) return saved ? fromSaved(saved) : Response.error();
  if (!response.ok) return response;

  let status: { user?: { id?: string; username?: string; encryptionMode?: string } | null; sessionPersistent?: boolean };
  try {
    status = (await response.clone().json()) as typeof status;
  } catch {
    return response;
  }
  const user = status.user;
  if (!user?.id || !user.username || !user.encryptionMode || status.sessionPersistent !== true) {
    await forgetSavedReads(deps);
    return response;
  }
  const current: Owner = { userId: user.id, username: user.username, mode: user.encryptionMode };
  if (!sameOwner(owner, current)) {
    // Another account, or the same one in another mode (a copy saved before a switch to end-to-end encryption would
    // otherwise keep its plain text): start again.
    await forgetSavedReads(deps);
    const fresh = await deps.caches.open(DATA_CACHE);
    await fresh.put(OWNER_KEY, Response.json(current));
  }
  await save(deps, current, STATUS_KEY, response.clone());
  return response;
}

/** The account's encryption settings and wrapped key: kept for the owner, so the app starts and unlocks offline. */
async function handleRead(request: Request, deps: OfflineDeps): Promise<Response> {
  const cache = await deps.caches.open(DATA_CACHE);
  const owner = await readOwner(cache);
  const saved = owner ? await cache.match(request.url) : undefined;
  const response = await fromNetwork(request, deps, saved !== undefined);
  if (!response) return saved ? fromSaved(saved) : Response.error();
  if (response.status === 401) {
    await forgetSavedReads(deps); // the session has ended
  } else if (response.ok && owner) {
    await save(deps, owner, request.url, response.clone());
  }
  return response;
}

/** The password settings are fetched with a POST that names the account; only the owner's are kept. */
async function handlePrelogin(request: Request, deps: OfflineDeps): Promise<Response> {
  const cache = await deps.caches.open(DATA_CACHE);
  const owner = await readOwner(cache);
  let username = "";
  try {
    username = String(((await request.clone().json()) as { username?: unknown }).username ?? "");
  } catch {
    // not JSON: the server answers it
  }
  const forOwner = owner !== null && username.trim().toUpperCase() === owner.username.toUpperCase();
  const saved = forOwner ? await cache.match(PRELOGIN_KEY) : undefined;
  const response = await fromNetwork(request, deps, saved !== undefined);
  if (!response) return saved ? fromSaved(saved) : Response.error();
  if (response.ok && forOwner) await save(deps, owner, PRELOGIN_KEY, response.clone());
  return response;
}

/** Answers a request to the API that `apiKind` chose. */
export async function handleApi(request: Request, kind: ApiKind, deps: OfflineDeps): Promise<Response> {
  switch (kind) {
    case "status":
      return handleStatus(request, deps);
    case "read":
      return handleRead(request, deps);
    case "prelogin":
      return handlePrelogin(request, deps);
    case "session-key":
      // Nothing is kept; failing is the fallback, since the unlock screen works offline. Without this, an end-to-end
      // account would wait on a network that never answers instead of reaching it.
      return (await fromNetwork(request, deps, true)) ?? Response.error();
    case "sign-out":
      // Deleted first, whether or not the server is reached: the person asked for nothing to stay here.
      await forgetSavedReads(deps);
      return deps.fetch(request);
  }
}

/** The app's own files: the page at "/", and what `vite.sw.config.ts` found in the build. */
export interface Shell {
  version: string;
  files: string[];
}

export const shellCache = (shell: Shell) => `${SHELL_CACHE_PREFIX}${shell.version}`;

/** Fetches one of the app's files to save it, trying once more when the request is dropped or refused. */
async function fetchShellFile(path: string, deps: OfflineDeps): Promise<Response> {
  let problem: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await deps.fetch(new Request(new URL(path, deps.origin), { cache: "reload", credentials: "same-origin" }));
      // The page must be the app's own: not a proxy's sign-in or error page, nor wherever a redirect led.
      const isPage = path !== "/" || (response.headers.get("Content-Type") ?? "").startsWith("text/html");
      if (response.ok && isPage && !response.redirected) return response;
      problem = new Error(`${path} answered ${response.status}${isPage ? "" : " without a page"}`);
    } catch (error) {
      problem = error;
    }
  }
  throw problem;
}

/**
 * Saves the app's files, all of them or none. A file that cannot be fetched (the connection dropped during the update,
 * a proxy refused a request) fails the install and deletes what was saved: the browser then keeps the installed worker
 * with its complete copy and tries again on a later visit. An install that left files out would delete that copy when
 * it activates (`dropOldShells`), and the app would no longer open without a connection.
 */
export async function saveShell(shell: Shell, deps: OfflineDeps): Promise<void> {
  if (shell.files.length === 0) return; // development: Vite serves the files itself
  const name = shellCache(shell);
  const cache = await deps.caches.open(name);
  const results = await Promise.allSettled(
    ["/", ...shell.files].map(async (path) => cache.put(path, await fetchShellFile(path, deps))),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed) {
    await deps.caches.delete(name);
    throw failed.reason;
  }
}

/** Deletes the files of earlier versions. */
export async function dropOldShells(shell: Shell, deps: OfflineDeps): Promise<void> {
  const current = shellCache(shell);
  for (const name of await deps.caches.keys()) {
    if (name.startsWith(SHELL_CACHE_PREFIX) && name !== current) await deps.caches.delete(name);
  }
}

/** Whether the worker answers this request for the app's own files. */
export function isShellRequest(request: Request, origin: string, shell: Shell): boolean {
  const url = new URL(request.url);
  if (url.origin !== origin || request.method !== "GET" || shell.files.length === 0) return false;
  if (request.mode === "navigate") return !/^\/(api|e2ee)\//.test(url.pathname) && !url.searchParams.has(ONLINE_PARAM);
  return shell.files.includes(url.pathname);
}

/**
 * Whether a page is this version's: every file under /assets it names is one this worker saved. After an update the
 * old worker still answers the first visit, and the new page names files only its successor saves; kept here, it
 * would replace this version's page and, should the successor fail to install, open offline without its scripts.
 */
async function isOwnPage(page: Response, shell: Shell): Promise<boolean> {
  const named = (await page.text()).match(/\/assets\/[^"'\s>)]+/g) ?? [];
  return named.every((path) => shell.files.includes(path));
}

/**
 * The app's files: fingerprinted files under /assets never change, so the saved copy is used; the page and the other
 * files (whose names stay the same across versions) come from the server when it answers in time (`fromNetwork`), and
 * are saved again. Error pages and redirects are never saved (`response.ok`, `redirected`).
 */
export async function handleShell(request: Request, shell: Shell, deps: OfflineDeps): Promise<Response> {
  const cache = await deps.caches.open(shellCache(shell));
  const url = new URL(request.url);
  const key = request.mode === "navigate" ? "/" : url.pathname;
  const saved = await cache.match(key);
  if (saved && key.startsWith("/assets/")) return saved;
  const response = await fromNetwork(request, deps, saved !== undefined);
  if (!response) return saved ? fromSaved(saved) : Response.error();
  // Any route of the app gets the same page, so one copy serves them all; only a real page is kept.
  const isPage = request.mode !== "navigate" || (response.headers.get("Content-Type") ?? "").startsWith("text/html");
  if (response.ok && isPage && !response.redirected && (request.mode !== "navigate" || (await isOwnPage(response.clone(), shell)))) {
    await cache.put(key, response.clone());
  }
  return response;
}
