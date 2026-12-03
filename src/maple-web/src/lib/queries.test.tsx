import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryKeys, REFRESH_WAIT_MS, useInvalidateNotes } from "./queries";

// After a save the lists are refreshed, but a read with no deadline on a network that hangs (#208) must not keep the
// save from finishing.

describe("refreshing the lists after a save", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("finishes after REFRESH_WAIT_MS even when a read under notes never answers", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let calls = 0;
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        // Like the reminders: answered once, then hanging.
        useQuery({ queryKey: queryKeys.reminders, queryFn: () => (calls++ === 0 ? Promise.resolve([]) : new Promise<never>(() => undefined)) });
        return useInvalidateNotes();
      },
      { wrapper },
    );
    await waitFor(() => expect(calls).toBe(1));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let done = false;
    void result.current().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(REFRESH_WAIT_MS - 1);
    expect(calls).toBe(2);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  it("finishes as soon as the lists are refreshed", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        useQuery({ queryKey: queryKeys.notes, queryFn: () => Promise.resolve(1) });
        return useInvalidateNotes();
      },
      { wrapper },
    );
    const started = Date.now();
    await result.current();
    expect(Date.now() - started).toBeLessThan(REFRESH_WAIT_MS);
  });
});
