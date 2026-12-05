// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, refreshAntiforgeryToken, request } from "./api";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("api client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(json({ token: "token-1", headerName: "X-XSRF-TOKEN" }));
    await refreshAntiforgeryToken();
    fetchMock.mockClear();
  });

  it("sends the antiforgery token with state-changing requests but not with reads", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    fetchMock.mockResolvedValueOnce(json({ id: "n1", content: "hello", tags: [], attachments: [] }, 201));

    await api.listNotes({ state: "feed" });
    await api.createNote("hello", []);

    const [, readInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [, writeInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(readInit.headers).not.toHaveProperty("X-XSRF-TOKEN");
    expect(writeInit.headers).toHaveProperty("X-XSRF-TOKEN", "token-1");
  });

  it("treats a successful answer with an empty body as no data (202 from Back up now)", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
    fetchMock.mockResolvedValueOnce(new Response("", { status: 200 }));

    await expect(api.admin.backup.run()).resolves.toBeUndefined();
    await expect(request("POST", "/api/v1/somewhere")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/admin/backup/run");
  });

  it("builds list queries without empty parameters", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [], nextCursor: null }));

    await api.listNotes({ state: "active", tag: "work", q: undefined, cursor: undefined, limit: 20 });

    const url = new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost");
    expect(url.pathname).toBe("/api/v1/notes");
    expect(Object.fromEntries(url.searchParams)).toEqual({ state: "active", tag: "work", limit: "20" });
  });

  it("refreshes a stale antiforgery token once and retries", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ title: "Missing or invalid antiforgery token." }, 400))
      .mockResolvedValueOnce(json({ token: "token-2", headerName: "X-XSRF-TOKEN" }))
      .mockResolvedValueOnce(json({ id: "n1" }, 201));

    await request("POST", "/api/v1/notes", { content: "x" });

    const [, retryInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(retryInit.headers).toHaveProperty("X-XSRF-TOKEN", "token-2");
  });

  it("turns problem details into an ApiError with field errors", async () => {
    fetchMock.mockResolvedValueOnce(json({ title: "Invalid", errors: { content: ["Write something or attach a file."] } }, 400));

    const error = await request("POST", "/api/v1/notes", { content: "" }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).fieldError("content")).toBe("Write something or attach a file.");
  });

  it("reports network failures clearly", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const error = await api.status().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toMatch(/cannot reach the server/i);
  });

  it("still sends a request when the antiforgery token cannot be fetched, so the service worker can answer offline", async () => {
    vi.resetModules(); // a fresh page, which holds no token yet
    const fresh = await import("./api");
    const offline = await import("./offline");
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ kdf: { salt: "c2FsdA==" }, upgrade: false }), {
          headers: { "Content-Type": "application/json", "X-Maple-Offline": "1" },
        }),
      );

    const prelogin = await fresh.api.prelogin("maple");

    expect(prelogin.upgrade).toBe(false);
    const [path, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(path).toBe("/api/v1/auth/prelogin");
    expect(init.headers).not.toHaveProperty("X-XSRF-TOKEN");
    expect(offline.isOffline()).toBe(true); // the answer was a saved copy
  });

  it("still sends a request when a proxy answers the antiforgery token request, as Cloudflare does with the tunnel down", async () => {
    vi.resetModules(); // a fresh page, which holds no token yet
    const fresh = await import("./api");
    fetchMock
      .mockResolvedValueOnce(new Response("<h1>Error 1033</h1>", { status: 530, headers: { "Content-Type": "text/html" } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ kdf: { salt: "c2FsdA==" }, upgrade: false }), {
          headers: { "Content-Type": "application/json", "X-Maple-Offline": "1" },
        }),
      );

    const prelogin = await fresh.api.prelogin("maple");

    expect(prelogin.upgrade).toBe(false);
    const [path, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(path).toBe("/api/v1/auth/prelogin");
    expect(init.headers).not.toHaveProperty("X-XSRF-TOKEN");
  });

  it("stops waiting for an antiforgery token that never comes, so unlocking works offline on a hanging network", async () => {
    vi.useFakeTimers();
    try {
      vi.resetModules(); // a fresh page, which holds no token yet
      const fresh = await import("./api");
      // The token request neither answers nor fails until it is cancelled (a VPN or Wi-Fi with no way out).
      fetchMock.mockImplementationOnce(
        (_path: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
          }),
      );
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ kdf: { salt: "c2FsdA==" }, upgrade: false }), {
          headers: { "Content-Type": "application/json", "X-Maple-Offline": "1" },
        }),
      );

      const pending = fresh.api.prelogin("maple");
      await vi.advanceTimersByTimeAsync(fresh.TOKEN_WAIT_MS - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1); // still waiting for the token
      await vi.advanceTimersByTimeAsync(1);
      const prelogin = await pending;

      expect(prelogin.upgrade).toBe(false);
      const [path, init] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(path).toBe("/api/v1/auth/prelogin");
      expect(init.headers).not.toHaveProperty("X-XSRF-TOKEN");
    } finally {
      vi.useRealTimers();
    }
  });
});
