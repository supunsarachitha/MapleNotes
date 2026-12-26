import { afterEach, describe, expect, it, vi } from "vitest";
import { dropOnlineParam, forgetWorkerReads, isOffline, noteApiResponse, ONLINE_PARAM, onlineAddress, serverUnreachable } from "./offline";

const saved = () => new Response(null, { headers: { "X-Maple-Offline": "1" } });

describe("opening the app past the service worker (Sign in again)", () => {
  afterEach(() => {
    noteApiResponse(new Response(null));
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("adds the online flag to the current address, keeping its search and hash", () => {
    expect(onlineAddress({ pathname: "/settings/notes", search: "?tab=2", hash: "#setting-x" })).toBe(
      `/settings/notes?tab=2&${ONLINE_PARAM}=1#setting-x`,
    );
  });

  it("removes the flag once the page has opened, so later reloads go through the worker", () => {
    window.history.replaceState(null, "", `/todo?${ONLINE_PARAM}=1#top`);
    dropOnlineParam();
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/todo#top");
  });

  it("tells a server that does not answer apart from a device without a connection", () => {
    noteApiResponse(saved());
    expect(serverUnreachable()).toBe(true);

    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    expect(serverUnreachable()).toBe(false); // the device is offline: signing in elsewhere cannot help
  });

  it("keeps showing saved copies when a proxy answers for the server, as Cloudflare does with the tunnel down", () => {
    noteApiResponse(saved());
    noteApiResponse(new Response("<h1>Error 1033</h1>", { status: 530 })); // a request the worker keeps no copy of
    noteApiResponse(new Response(null, { status: 502 }));
    expect(isOffline()).toBe(true);
    expect(serverUnreachable()).toBe(true);

    noteApiResponse(new Response(null, { status: 404 })); // the server itself answered
    expect(isOffline()).toBe(false);
  });
});

describe("the service worker's saved reads when the session ends (#245)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are deleted by the page when a read gets 401, since the worker no longer sees the note reads", async () => {
    const deleted = vi.fn(async () => true);
    vi.stubGlobal("caches", { delete: deleted });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    const { request } = await import("./api/request");

    await expect(request("GET", "/api/v1/notes?state=active")).rejects.toMatchObject({ status: 401 });
    expect(deleted).toHaveBeenCalledWith("maple-offline-data");
  });

  it("are kept when a read made while signed out gets 401 (the sign-in page), so unlocking offline still works", async () => {
    const deleted = vi.fn(async () => true);
    vi.stubGlobal("caches", { delete: deleted });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    const { request } = await import("./api/request");

    await expect(request("GET", "/api/v1/auth/session-key")).rejects.toMatchObject({ status: 401 });
    expect(deleted).not.toHaveBeenCalled();
  });

  it("are left alone when there is no Cache Storage (an insecure page)", async () => {
    await expect(forgetWorkerReads()).resolves.toBeUndefined();
  });
});
