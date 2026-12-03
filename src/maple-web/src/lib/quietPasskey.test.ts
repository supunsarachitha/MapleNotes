import { describe, expect, it } from "vitest";
import { ApiError } from "./apiError";
import { PasskeyCancelled, PasskeyUnavailable } from "./passkeys";
import { QUIET_MAX_FAILURES, quietPasskeyHost, quietRetry } from "./quietPasskey";

describe("quietPasskeyHost", () => {
  it("skips IP addresses, where WebAuthn refuses the site's identity", () => {
    expect(quietPasskeyHost("127.0.0.1")).toBe(false);
    expect(quietPasskeyHost("192.168.10.5")).toBe(false);
    expect(quietPasskeyHost("[::1]")).toBe(false);
    expect(quietPasskeyHost("::1")).toBe(false);
  });

  it("allows names, including localhost", () => {
    expect(quietPasskeyHost("localhost")).toBe(true);
    expect(quietPasskeyHost("b.localhost")).toBe(true);
    expect(quietPasskeyHost("notes.example.com")).toBe(true);
    expect(quietPasskeyHost("1password.example")).toBe(true);
  });
});

describe("quietRetry", () => {
  it("backs off after failures that came at once and stops after a few", () => {
    const delays: number[] = [];
    let failures = 0;
    for (;;) {
      const next = quietRetry(new Error("boom"), failures, 5);
      if (!next) break;
      delays.push(next.delayMs);
      failures = next.failures;
    }
    expect(delays).toEqual([2000, 4000, 8000]);
    expect(failures).toBe(QUIET_MAX_FAILURES);
  });

  it("counts a cancel that came at once as a failure", () => {
    expect(quietRetry(new PasskeyCancelled(), 0, 3)).toEqual({ delayMs: 2000, failures: 1 });
    expect(quietRetry(new PasskeyCancelled(), QUIET_MAX_FAILURES, 3)).toBeNull();
  });

  it("restarts after a prompt that ran and timed out, without counting a failure", () => {
    expect(quietRetry(new PasskeyCancelled(), 2, 60_000)).toEqual({ delayMs: 1000, failures: 2 });
  });

  it("never retries while the server answers 429, or where passkeys cannot work", () => {
    expect(quietRetry(new ApiError(429, { title: "Too many requests." }), 0, 5)).toBeNull();
    expect(quietRetry(new PasskeyUnavailable("Passkeys work only at the site's own address, over HTTPS."), 0, 5)).toBeNull();
  });
});
