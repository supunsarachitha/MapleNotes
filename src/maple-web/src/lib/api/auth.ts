import type { SignedInSession, SignInNotice, AuthStatus, CredentialProof, KdfParamsWire, Prelogin, User } from "../types";
import { forgetCopy } from "../noteCopy";
import { forgetPendingChanges } from "../outbox";
import { request, refreshAntiforgeryToken, SESSION_KEY_WAIT_MS } from "./request";

// Sign-in endpoints take keys derived from the password, never the password itself; lib/auth.ts derives them.
export const authApi = {
  status: () => request<AuthStatus>("GET", "/api/v1/auth/status"),

  prelogin: (username: string) => request<Prelogin>("POST", "/api/v1/auth/prelogin", { username }),

  async login(body: { username: string; authKey: string; rememberMe: boolean; password?: string; twoFactorCode?: string }): Promise<User> {
    const user = await request<User>("POST", "/api/v1/auth/login", body);
    await refreshAntiforgeryToken();
    return user;
  },

  async register(body: { username: string; kdf: KdfParamsWire; authKey: string; displayName?: string }): Promise<User> {
    const user = await request<User>("POST", "/api/v1/auth/register", body);
    await refreshAntiforgeryToken();
    return user;
  },

  async logout(): Promise<void> {
    await forgetCopy(); // first, like the service worker's copies: the person asked for nothing to stay here
    await request<void>("POST", "/api/v1/auth/logout");
    // Only once signed out: a sign-out that cannot reach the server leaves the session, and its changes, as they were.
    await forgetPendingChanges();
    await refreshAntiforgeryToken();
  },

  changePassword: (body: { current: CredentialProof; newKdf: KdfParamsWire; newAuthKey: string; newWrappedKey?: string }) =>
    request<void>("PUT", "/api/v1/auth/password", body),

  /** This session's secret (see crypto/keystore.ts). */
  /** Given up after SESSION_KEY_WAIT_MS, so an end-to-end account reaches the unlock screen on a hanging network. */
  sessionKey: () => request<{ key: string }>("GET", "/api/v1/auth/session-key", undefined, true, true, SESSION_KEY_WAIT_MS),

  /** The account's signed-in browsers and devices, most recently used first. */
  sessions: () => request<SignedInSession[]>("GET", "/api/v1/auth/sessions"),

  /** Signs another browser or device out (this one signs out with logout). */
  endSession: (id: string) => request<void>("DELETE", `/api/v1/auth/sessions/${id}`),
  /** Sign-ins from new devices not dismissed yet; this browser's own is left out. */
  signInNotices: () => request<SignInNotice[]>("GET", "/api/v1/auth/sign-in-notices"),
  /** Dismisses a new-device notice on every device ("It was me"). */
  dismissSignInNotice: (id: string) => request<void>("POST", `/api/v1/auth/sign-in-notices/${id}/dismiss`),

  async signOutEverywhere(): Promise<void> {
    await forgetCopy();
    await request<void>("POST", "/api/v1/auth/sign-out-everywhere");
    await forgetPendingChanges();
    await refreshAntiforgeryToken();
  },
};
