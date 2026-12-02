import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, STARTUP_WAIT_MS } from "./App";
import { api, SESSION_KEY_WAIT_MS } from "./lib/api";
import { e2ee } from "./lib/e2ee";
import { DEFAULT_PREFERENCES } from "./lib/preferences";
import type { User } from "./lib/types";

// Starting on a network that neither answers nor fails (a VPN or private DNS with no way out, Wi-Fi without internet):
// the app must end on a screen that says something, never on a spinner that looks like the launch screen.

const user: User = {
  id: "0192f3a1-7c2e-7d4b-9a1c-3e5f7a9b1c2d",
  username: "maple",
  displayName: "Maple",
  role: "User",
  encryptionMode: "EndToEnd",
  hasEndToEndKey: true,
  createdAtUtc: "2026-09-28T12:00:00Z",
  preferences: DEFAULT_PREFERENCES,
};

const never = <T,>() => new Promise<T>(() => undefined);

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("starting without an answer from the server", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it(`says it cannot reach the server, with Try again, after ${STARTUP_WAIT_MS / 1000} s of waiting for the status`, async () => {
    vi.spyOn(api, "status").mockImplementation(never);
    renderApp();

    await advance(STARTUP_WAIT_MS - 100);
    expect(screen.queryByText(/cannot reach its server/)).not.toBeInTheDocument();
    await advance(100);

    expect(screen.getByText("Maple Notes cannot reach its server right now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("says so too while the end-to-end key check does not finish", async () => {
    vi.spyOn(api, "status").mockResolvedValue({ setupRequired: false, registrationOpen: false, user });
    vi.spyOn(e2ee, "restore").mockImplementation(never);
    renderApp();

    await advance(STARTUP_WAIT_MS);

    expect(screen.getByText("Maple Notes cannot reach its server right now.")).toBeInTheDocument();
  });

  it("gives up on the session's secret, so an end-to-end account reaches the unlock screen", async () => {
    vi.spyOn(api, "status").mockResolvedValue({ setupRequired: false, registrationOpen: false, user });
    const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/v1/auth/session-key") return Promise.resolve(new Response(null, { status: 404 }));
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError"))),
      );
    });
    vi.stubGlobal("fetch", fetch);
    renderApp();

    await advance(SESSION_KEY_WAIT_MS);

    expect(await screen.findByRole("heading", { name: "Unlock your notes" })).toBeInTheDocument();
    expect(fetch.mock.calls.find(([input]) => String(input) === "/api/v1/auth/session-key")?.[1]?.signal?.aborted).toBe(true);
  });
});
