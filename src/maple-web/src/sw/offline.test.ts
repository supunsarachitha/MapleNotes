// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiKind,
  DATA_CACHE,
  dropOldShells,
  handleApi,
  handleShell,
  isShellRequest,
  dropSavedNoteReads,
  NETWORK_WAIT_MS,
  OFFLINE_HEADER,
  ONLINE_PARAM,
  saveShell,
  shellCache,
  UNREACHABLE_MS,
  type OfflineDeps,
  type Shell,
} from "./offline";

const ORIGIN = "https://notes.example";
const url = (path: string) => new URL(path, ORIGIN).href;

/** Cache Storage as the worker sees it, in memory; keys keep the order entries were last written in. */
class FakeCache {
  readonly entries = new Map<string, { body: ArrayBuffer; status: number; headers: [string, string][] }>();
  private key(request: RequestInfo | URL): string {
    return url(typeof request === "string" ? request : request instanceof URL ? request.href : request.url);
  }
  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const saved = this.entries.get(this.key(request));
    return saved && new Response(saved.body.byteLength ? saved.body : null, { status: saved.status, headers: saved.headers });
  }
  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    const key = this.key(request);
    const entry = { body: await response.arrayBuffer(), status: response.status, headers: [...response.headers] };
    this.entries.delete(key);
    this.entries.set(key, entry);
  }
  async delete(request: RequestInfo | URL): Promise<boolean> {
    return this.entries.delete(this.key(request));
  }
  async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((key) => new Request(key));
  }
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();
  async open(name: string): Promise<Cache> {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    return this.stores.get(name) as unknown as Cache;
  }
  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }
}

/** A server that answers from a table of paths, or is unreachable when `online` is false. */
function setUp() {
  const caches = new FakeCaches();
  const routes = new Map<string, () => Response>();
  const state = { online: true };
  const deps: OfflineDeps = {
    origin: ORIGIN,
    caches,
    reach: { unreachableUntil: 0 },
    fetch: async (request) => {
      if (!state.online) throw new TypeError("Failed to fetch");
      const route = routes.get(`${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`);
      return route ? route() : new Response(null, { status: 404 });
    },
  };
  const send = async (path: string, init?: RequestInit) => {
    const request = new Request(url(path), init);
    const kind = apiKind(request, ORIGIN);
    if (!kind) throw new Error(`${path} is not handled`);
    return handleApi(request, kind, deps);
  };
  const saved = () => [...(caches.stores.get(DATA_CACHE)?.entries.keys() ?? [])].map((key) => key.slice(ORIGIN.length));
  return { caches, routes, state, deps, send, saved };
}

const user = (id = "u1", encryptionMode = "AtRest") => ({ id, username: "maple", encryptionMode });
const status = (body: object) => () => Response.json({ setupRequired: false, registrationOpen: false, ...body });

describe("offline reading in the service worker", () => {
  let t: ReturnType<typeof setUp>;
  beforeEach(() => {
    t = setUp();
    t.routes.set("GET /api/v1/auth/status", status({ user: user(), sessionPersistent: true }));
    t.routes.set("GET /api/v1/account/encryption", () => Response.json({ mode: "AtRest" }));
  });

  it("answers reads from the server, and from the copy it saved once the server cannot be reached", async () => {
    await t.send("/api/v1/auth/status");
    const online = await t.send("/api/v1/account/encryption");
    expect(online.headers.get(OFFLINE_HEADER)).toBeNull();

    t.state.online = false;
    const offline = await t.send("/api/v1/account/encryption");
    const offlineStatus = await t.send("/api/v1/auth/status");

    expect(await offline.json()).toEqual({ mode: "AtRest" });
    expect(offline.headers.get(OFFLINE_HEADER)).toBe("1");
    expect(((await offlineStatus.json()) as { user: { id: string } }).user.id).toBe("u1");
    expect((await t.send("/api/v1/account/e2ee")).type).toBe("error"); // never read: nothing to show
  });

  it("keeps nothing for a session that ends with the browser", async () => {
    t.routes.set("GET /api/v1/auth/status", status({ user: user(), sessionPersistent: false }));
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/account/encryption");

    expect(t.saved()).toEqual([]);
    t.state.online = false;
    expect((await t.send("/api/v1/account/encryption")).type).toBe("error");
  });

  it.each([
    ["the session has ended", status({ user: null })],
    ["another account signed in", status({ user: user("u2"), sessionPersistent: true })],
    ["the account switched to end-to-end encryption", status({ user: user("u1", "EndToEnd"), sessionPersistent: true })],
    ["the session no longer outlives the browser", status({ user: user(), sessionPersistent: false })],
  ])("deletes what it saved when %s", async (_, next) => {
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/account/encryption");
    expect(t.saved()).toContain("/api/v1/account/encryption");

    t.routes.set("GET /api/v1/auth/status", next);
    await t.send("/api/v1/auth/status");

    expect(t.saved()).not.toContain("/api/v1/account/encryption");
  });

  it("deletes the page's copy of every note whenever it deletes its saved reads, and never keeps the versions list", async () => {
    const forgetNoteCopy = vi.fn(async () => undefined);
    t.deps.forgetNoteCopy = forgetNoteCopy;
    await t.send("/api/v1/auth/status"); // a first owner: whatever was there before is not vouched for
    await t.send("/api/v1/auth/status");
    expect(forgetNoteCopy).toHaveBeenCalledTimes(1);
    expect(apiKind(new Request(url("/api/v1/notes/versions")), ORIGIN)).toBeNull();

    t.routes.set("GET /api/v1/auth/status", status({ user: user("u2"), sessionPersistent: true }));
    await t.send("/api/v1/auth/status");
    expect(forgetNoteCopy).toHaveBeenCalledTimes(2);
    await t.send("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
    expect(forgetNoteCopy).toHaveBeenCalledTimes(3);
  });

  it("deletes what it saved when a read gets 401", async () => {
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/account/encryption");
    t.routes.set("GET /api/v1/account/encryption", () => new Response(null, { status: 401 }));

    await t.send("/api/v1/account/encryption");

    expect(t.saved()).toEqual([]);
  });

  it("deletes what it saved on sign-out, even when the server cannot be reached", async () => {
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/account/encryption");
    t.state.online = false;

    await t.send("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);

    expect(t.caches.stores.has(DATA_CACHE)).toBe(false);
  });

  it("does not save a read that arrives after a sign-out", async () => {
    await t.send("/api/v1/auth/status");
    let answer!: () => void;
    t.routes.set("GET /api/v1/account/e2ee", () => Response.json({ wrappedKey: "AQID" }));
    const slow = t.deps.fetch;
    t.deps.fetch = async (request) => {
      if (new URL(request.url).pathname === "/api/v1/account/e2ee") await new Promise<void>((resolve) => (answer = resolve));
      return slow(request);
    };

    const reading = t.send("/api/v1/account/e2ee");
    await new Promise((resolve) => setTimeout(resolve, 0));
    await t.send("/api/v1/auth/logout", { method: "POST" });
    answer();
    await reading;

    expect(t.saved()).toEqual([]);
  });

  it("keeps the password settings of the account it saves for, so the password unlocks offline", async () => {
    t.routes.set("POST /api/v1/auth/prelogin", () => Response.json({ kdf: { salt: "c2FsdA==" }, upgrade: false }));
    t.routes.set("GET /api/v1/account/e2ee", () => Response.json({ wrappedKey: "AQID" }));
    await t.send("/api/v1/auth/status");
    const prelogin = (username: string) =>
      t.send("/api/v1/auth/prelogin", { method: "POST", body: JSON.stringify({ username }), headers: { "Content-Type": "application/json" } });
    await prelogin("someone-else");
    await prelogin("MAPLE");
    await t.send("/api/v1/account/e2ee");

    t.state.online = false;
    expect((await (await prelogin("maple")).json()) as object).toEqual({ kdf: { salt: "c2FsdA==" }, upgrade: false });
    expect((await prelogin("someone-else")).type).toBe("error");
    expect(await (await t.send("/api/v1/account/e2ee")).json()).toEqual({ wrappedKey: "AQID" });
  });

  it("leaves the notes to the page, which reads them offline from its copy of every note (#245)", () => {
    for (const path of ["/api/v1/notes?state=active", "/api/v1/notes/0190a5d0-0000-7000-8000-000000000000", "/api/v1/notes/daily/2026-12-03", "/api/v1/tags", "/api/v1/labels"]) {
      expect(apiKind(new Request(url(path)), ORIGIN), path).toBeNull();
    }
  });

  it("deletes the note reads an earlier worker saved, and keeps what starting and unlocking need (#245)", async () => {
    t.routes.set("POST /api/v1/auth/prelogin", () => Response.json({ kdf: { salt: "c2FsdA==" }, upgrade: false }));
    t.routes.set("GET /api/v1/account/e2ee", () => Response.json({ wrappedKey: "AQID" }));
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/auth/prelogin", { method: "POST", body: JSON.stringify({ username: "maple" }), headers: { "Content-Type": "application/json" } });
    await t.send("/api/v1/account/e2ee");
    // What a worker before #245 kept next to them.
    const cache = await t.caches.open(DATA_CACHE);
    for (const path of ["/api/v1/notes?state=active", "/api/v1/notes/daily/2026-12-03", "/api/v1/tags", "/api/v1/labels?kind=Note"]) {
      await cache.put(path, Response.json({ items: [] }));
    }

    await dropSavedNoteReads(t.deps);

    expect(t.saved().sort()).toEqual(["/__maple-offline/owner", "/__maple-offline/prelogin", "/api/v1/account/e2ee", "/api/v1/auth/status"]);
    await dropSavedNoteReads(setUp().deps); // nothing saved at all: nothing to do
  });

  it("leaves files, searches, secrets and administration to the network", () => {
    for (const path of [
      "/api/v1/auth/antiforgery",
      "/api/v1/attachments/0190a5d0-0000-7000-8000-000000000000",
      "/api/v1/notes?state=active&q=secret",
      "/api/v1/admin/users",
      "/api/v1/link-preview?url=https%3A%2F%2Fexample.com",
      "/api/v1/notesextra",
    ]) {
      expect(apiKind(new Request(url(path)), ORIGIN), path).toBeNull();
    }
    expect(apiKind(new Request(url("/api/v1/notes"), { method: "POST" }), ORIGIN)).toBeNull();
    // The session's secret is never kept either; the worker only stops waiting for it (below).
    expect(apiKind(new Request(url("/api/v1/auth/session-key")), ORIGIN)).toBe("session-key");
    expect(apiKind(new Request("https://elsewhere.example/api/v1/notes"), ORIGIN)).toBeNull();
  });
});

describe("the app's files in the service worker", () => {
  const shell: Shell = { version: "v2", files: ["/assets/index-abc.js", "/favicon.svg"] };
  let t: ReturnType<typeof setUp>;
  const page = () => new Response("<!doctype html><title>Maple Notes</title>", { headers: { "Content-Type": "text/html" } });

  beforeEach(() => {
    t = setUp();
    t.routes.set("GET /", page);
    t.routes.set("GET /assets/index-abc.js", () => new Response("console.log(1)"));
    t.routes.set("GET /favicon.svg", () => new Response("<svg/>"));
  });

  const navigate = (path: string) => {
    const request = new Request(url(path));
    Object.defineProperty(request, "mode", { value: "navigate" }); // Node's Request cannot be built as a navigation
    return request;
  };

  it("opens the app without a connection: any route gets the saved page", async () => {
    await saveShell(shell, t.deps);
    t.state.online = false;

    const response = await handleShell(navigate("/settings/encryption"), shell, t.deps);
    const script = await handleShell(new Request(url("/assets/index-abc.js")), shell, t.deps);

    expect(await response.text()).toContain("<title>Maple Notes</title>");
    expect(await script.text()).toBe("console.log(1)");
  });

  it("saves the lazily loaded pages when it installs, so they open offline without an earlier visit", async () => {
    const split: Shell = { version: "v3", files: ["/assets/index-abc.js", "/assets/SettingsPage-def.js"] };
    t.routes.set("GET /assets/SettingsPage-def.js", () => new Response("export const SettingsPage = 1"));
    await saveShell(split, t.deps);
    t.state.online = false;

    expect(isShellRequest(new Request(url("/assets/SettingsPage-def.js")), ORIGIN, split)).toBe(true);
    const chunk = await handleShell(new Request(url("/assets/SettingsPage-def.js")), split, t.deps);

    expect(await chunk.text()).toBe("export const SettingsPage = 1");
  });

  it("handles navigations and its own files, but never the API or end-to-end files", () => {
    expect(isShellRequest(navigate("/todo"), ORIGIN, shell)).toBe(true);
    expect(isShellRequest(new Request(url("/favicon.svg")), ORIGIN, shell)).toBe(true);
    expect(isShellRequest(navigate("/api/v1/export"), ORIGIN, shell)).toBe(false);
    expect(isShellRequest(navigate("/e2ee/export/abc"), ORIGIN, shell)).toBe(false);
    expect(isShellRequest(new Request(url("/api/v1/branding/icon")), ORIGIN, shell)).toBe(false);
    expect(isShellRequest(navigate("/"), ORIGIN, { version: "dev", files: [] })).toBe(false); // development
  });

  it("keeps the installed version when a file of the new one cannot be fetched, so the app still opens offline", async () => {
    const old: Shell = { version: "v1", files: ["/assets/index-old.js"] };
    t.routes.set("GET /assets/index-old.js", () => new Response("console.log(0)"));
    await saveShell(old, t.deps);
    // The update downloads while the connection drops: the page never arrives.
    t.routes.set("GET /", () => new Response(null, { status: 502 }));

    await expect(saveShell(shell, t.deps)).rejects.toThrow();

    // The install failed, so the browser keeps the old worker; its copy is whole and no partial copy is left behind.
    expect(await t.caches.keys()).toEqual([shellCache(old)]);
    t.state.online = false;
    const response = await handleShell(navigate("/"), old, t.deps);
    expect(await response.text()).toContain("<title>Maple Notes</title>");
  });

  it("does not keep a newer version's page, whose scripts it has not saved, in place of its own", async () => {
    const old: Shell = { version: "v1", files: ["/assets/index-old.js"] };
    const pageOf = (script: string) => () =>
      new Response(`<!doctype html><title>Maple Notes</title><script type="module" src="${script}"></script>`, {
        headers: { "Content-Type": "text/html" },
      });
    t.routes.set("GET /", pageOf("/assets/index-old.js"));
    t.routes.set("GET /assets/index-old.js", () => new Response("console.log(0)"));
    await saveShell(old, t.deps);
    // The server was updated; the old worker still answers the first visit (its successor installs meanwhile).
    t.routes.set("GET /", pageOf("/assets/index-new.js"));
    expect(await (await handleShell(navigate("/"), old, t.deps)).text()).toContain("index-new.js");

    t.state.online = false;
    const offline = await (await handleShell(navigate("/"), old, t.deps)).text();

    expect(offline).toContain("/assets/index-old.js");
    expect(await (await handleShell(new Request(url("/assets/index-old.js")), old, t.deps)).text()).toBe("console.log(0)");
  });

  it("fails the install when the connection goes away while it downloads", async () => {
    t.routes.set("GET /favicon.svg", () => {
      t.state.online = false; // every later request fails
      return new Response("<svg/>");
    });

    await expect(saveShell({ version: "v2", files: ["/favicon.svg", "/assets/index-abc.js"] }, t.deps)).rejects.toThrow();
    expect(await t.caches.keys()).toEqual([]);
  });

  it("tries a dropped request once more before giving up", async () => {
    let calls = 0;
    t.routes.set("GET /assets/index-abc.js", () => {
      calls += 1;
      return calls === 1 ? new Response(null, { status: 503 }) : new Response("console.log(1)");
    });

    await saveShell(shell, t.deps);
    t.state.online = false;

    expect(calls).toBe(2);
    expect(await (await handleShell(new Request(url("/assets/index-abc.js")), shell, t.deps)).text()).toBe("console.log(1)");
  });

  it("does not take a page that is not the app (a proxy's sign-in or error page) as the app's page", async () => {
    t.routes.set("GET /", () => Response.json({ error: "Forbidden" }));

    await expect(saveShell(shell, t.deps)).rejects.toThrow();
    expect(await t.caches.keys()).toEqual([]);
  });

  it("removes the files of earlier versions", async () => {
    await saveShell({ version: "v1", files: ["/favicon.svg"] }, t.deps);
    await saveShell(shell, t.deps);

    await dropOldShells(shell, t.deps);

    expect(await t.caches.keys()).toEqual([shellCache(shell)]);
  });
});

/** A network that neither answers nor fails (a VPN or private DNS with no way out): requests wait until cancelled. */
function hangingNetwork(deps: OfflineDeps) {
  const sent: { request: Request; signal?: AbortSignal }[] = [];
  deps.fetch = (request, init) => {
    sent.push({ request, signal: init?.signal });
    return new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError"))),
    );
  };
  return sent;
}

/** Whether a promise has settled after the pending microtasks ran. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(
    () => (done = true),
    () => (done = true),
  );
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

const navigation = (path: string) => {
  const request = new Request(url(path));
  Object.defineProperty(request, "mode", { value: "navigate" });
  return request;
};

/** A response as the browser hands it to the worker; Node cannot build redirected or opaque ones itself. */
function as(response: Response, props: { type?: ResponseType; redirected?: boolean; url?: string }): Response {
  for (const [key, value] of Object.entries(props)) Object.defineProperty(response, key, { value });
  return response;
}

describe("a server that cannot be reached in time", () => {
  const shell: Shell = { version: "v2", files: ["/assets/index-abc.js", "/favicon.svg"] };
  const page = () => new Response("<!doctype html><title>Maple Notes</title>", { headers: { "Content-Type": "text/html" } });
  let t: ReturnType<typeof setUp>;

  beforeEach(async () => {
    t = setUp();
    t.routes.set("GET /", page);
    t.routes.set("GET /assets/index-abc.js", () => new Response("console.log(1)"));
    t.routes.set("GET /favicon.svg", () => new Response("<svg/>"));
    t.routes.set("GET /api/v1/auth/status", status({ user: user(), sessionPersistent: true }));
    t.routes.set("GET /api/v1/account/encryption", () => Response.json({ mode: "AtRest" }));
    await saveShell(shell, t.deps);
    await t.send("/api/v1/auth/status");
    await t.send("/api/v1/account/encryption");
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("opens the saved page after NETWORK_WAIT_MS instead of waiting for ever, and cancels the request", async () => {
    const sent = hangingNetwork(t.deps);
    const opening = handleShell(navigation("/quick"), shell, t.deps);

    await vi.advanceTimersByTimeAsync(NETWORK_WAIT_MS - 1);
    expect(await settled(opening)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const response = await opening;
    expect(await response.text()).toContain("<title>Maple Notes</title>");
    expect(response.headers.get(OFFLINE_HEADER)).toBe("1");
    expect(sent[0]?.signal?.aborted).toBe(true); // frees the connection for later requests
  });

  it("answers the saved status and encryption settings after the wait", async () => {
    hangingNetwork(t.deps);
    const reading = t.send("/api/v1/account/encryption");
    await vi.advanceTimersByTimeAsync(NETWORK_WAIT_MS);

    const response = await reading;
    expect(await response.json()).toEqual({ mode: "AtRest" });
    expect(response.headers.get(OFFLINE_HEADER)).toBe("1");
  });

  it("after one request ran out of time, answers the next ones from saved copies at once, then tries the server again", async () => {
    const sent = hangingNetwork(t.deps);
    const opening = handleShell(navigation("/"), shell, t.deps);
    await vi.advanceTimersByTimeAsync(NETWORK_WAIT_MS);
    await opening;

    // Starting the app reads the status and the encryption settings: neither waits again.
    const statusNow = t.send("/api/v1/auth/status");
    const notesNow = t.send("/api/v1/account/encryption");
    expect(await settled(statusNow)).toBe(true);
    expect(await settled(notesNow)).toBe(true);
    expect((await statusNow).headers.get(OFFLINE_HEADER)).toBe("1");
    expect(sent).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(UNREACHABLE_MS);
    void t.send("/api/v1/account/encryption");
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2); // the server gets another chance
  });

  it("keeps waiting for the network when it has nothing saved for the request", async () => {
    let answer!: (response: Response) => void;
    t.deps.fetch = () => new Promise<Response>((resolve) => (answer = resolve));
    const reading = t.send("/api/v1/account/e2ee");

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await settled(reading)).toBe(false);
    answer(Response.json({ items: [] }));

    expect(await (await reading).json()).toEqual({ items: [] });
  });

  it("uses the server's answer when it comes in time, and saves it", async () => {
    t.routes.set("GET /api/v1/account/encryption", () => Response.json({ mode: "EndToEnd" }));
    const online = await t.send("/api/v1/account/encryption");
    expect(online.headers.get(OFFLINE_HEADER)).toBeNull();

    t.state.online = false;
    expect(await (await t.send("/api/v1/account/encryption")).json()).toEqual({ mode: "EndToEnd" });
  });

  it("fails the session's secret after the wait, so an end-to-end account reaches the unlock screen, and keeps nothing", async () => {
    t.routes.set("GET /api/v1/auth/session-key", () => Response.json({ key: "c2VjcmV0" }));
    await t.send("/api/v1/auth/session-key");
    expect(t.saved()).not.toContain("/api/v1/auth/session-key");

    hangingNetwork(t.deps);
    const asking = t.send("/api/v1/auth/session-key");
    await vi.advanceTimersByTimeAsync(NETWORK_WAIT_MS);

    expect((await asking).type).toBe("error");
    expect(t.saved()).not.toContain("/api/v1/auth/session-key");
  });

  it.each([502, 503, 504, 520, 522, 524, 530])("answers from saved copies when a proxy answers %i, and keeps the copies", async (code) => {
    const failure = () => new Response("<h1>Error 1033</h1>", { status: code, headers: { "Content-Type": "text/html" } });
    t.routes.set("GET /", failure);
    t.routes.set("GET /api/v1/account/encryption", failure);

    const opened = await handleShell(navigation("/"), shell, t.deps);
    const notes = await t.send("/api/v1/account/encryption");

    expect(await opened.text()).toContain("<title>Maple Notes</title>");
    expect(opened.headers.get(OFFLINE_HEADER)).toBe("1");
    expect(await notes.json()).toEqual({ mode: "AtRest" });
    expect(notes.headers.get(OFFLINE_HEADER)).toBe("1");
    t.state.online = false;
    expect(await (await handleShell(navigation("/"), shell, t.deps)).text()).toContain("<title>Maple Notes</title>");
  });

  it("passes a proxy's error on when it has nothing saved for the request", async () => {
    t.routes.set("GET /api/v1/account/e2ee", () => new Response("tunnel down", { status: 530 }));
    expect((await t.send("/api/v1/account/e2ee")).status).toBe(530);
    expect(t.saved()).not.toContain("/api/v1/account/e2ee");
  });

  it("answers from saved copies when it is sent to a sign-in page elsewhere (Cloudflare Access), and keeps the copies", async () => {
    t.routes.set("GET /settings", () => as(new Response(null, { status: 200 }), { type: "opaqueredirect" }));
    t.routes.set("GET /api/v1/account/encryption", () =>
      as(new Response("<form>Sign in</form>", { headers: { "Content-Type": "text/html" } }), {
        redirected: true,
        url: "https://team.cloudflareaccess.com/cdn-cgi/access/login",
      }),
    );

    const opened = await handleShell(navigation("/settings"), shell, t.deps);
    const notes = await t.send("/api/v1/account/encryption");

    expect(await opened.text()).toContain("<title>Maple Notes</title>");
    expect(opened.headers.get(OFFLINE_HEADER)).toBe("1");
    expect(await notes.json()).toEqual({ mode: "AtRest" });
    t.state.online = false;
    expect(await (await t.send("/api/v1/account/encryption")).json()).toEqual({ mode: "AtRest" });
  });

  it("still deletes the saved copies on a real 401", async () => {
    t.routes.set("GET /api/v1/account/encryption", () => new Response(null, { status: 401 }));
    expect((await t.send("/api/v1/account/encryption")).status).toBe(401);
    expect(t.saved()).toEqual([]);
  });

  it("leaves a page opened with the online flag to the server, so an expired sign-in page can be renewed", () => {
    expect(isShellRequest(navigation(`/?${ONLINE_PARAM}=1`), ORIGIN, shell)).toBe(false);
    expect(isShellRequest(navigation("/settings?tab=1"), ORIGIN, shell)).toBe(true);
  });
});
