import type {
  ConfirmationStatus,
  ConversionBatch,
  CredentialProof,
  DeletedContent,
  EncryptedNoteWire,
  EncryptionMode,
  EncryptionStatus,
  KdfParamsWire,
  NoteMood,
  Preferences,
  StorageUsage,
  Passkey,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
  PasskeyUnlockKey,
  TwoFactorSetup,
  TwoFactorStatus,
  User,
} from "../types";
import type { NewPasskeyWire, PasskeyAssertionWire } from "../passkeys";
import { copyChanged, forgetCopy } from "../noteCopy";
import { forgetPendingChanges } from "../outbox";
import { request, query, sendForm, confirmWith, refreshAntiforgeryToken } from "./request";
import { changes } from "./saving";

/** The account's settings and security (lib/api.ts joins every area into `api`). */
export const accountApi = {
  /** Writing and feature preferences; the whole object is replaced (fields left out take their defaults). */
  setPreferences: (preferences: Preferences) => request<Preferences>("PUT", "/api/v1/account/preferences", preferences),

  /** How much this account stores (its own notes and files only). */
  storage: () => request<StorageUsage>("GET", "/api/v1/account/storage"),

  encryption: () => request<EncryptionStatus>("GET", "/api/v1/account/encryption"),

  /**
   * Off or at rest; or back to end-to-end while the account still has its key (the first time uses e2ee.enable). An
   * account with an end-to-end key also sends the new mode sealed with it (lib/modeRecord.ts).
   */
  setEncryption: (mode: EncryptionMode, proof: CredentialProof, modeRecord?: string) =>
    request<EncryptionStatus>("PUT", "/api/v1/account/encryption", { mode, proof, ...(modeRecord ? { modeRecord } : {}) }),

  /** The browser's conversion of existing content after a change to or from end-to-end encryption. */
  conversion: {
    batch: (limit = 10) => request<ConversionBatch>("GET", `/api/v1/account/conversion${query({ limit })}`),
    note: async (id: string, body: { updatedAtUtc: string; content?: string; encrypted?: EncryptedNoteWire; mood?: NoteMood }) =>
      changes(await request<void>("PUT", `/api/v1/account/conversion/notes/${id}`, body)),
    attachment: (id: string, form: FormData) => sendForm("PUT", `/api/v1/account/conversion/attachments/${id}`, form),
  },

  /** End-to-end key material; the server stores it wrapped and cannot open it (docs/e2ee-spec.md §3, §6). */
  e2ee: {
    key: () => request<{ wrappedKey: string }>("GET", "/api/v1/account/e2ee"),
    enable: (body: { proof: CredentialProof; wrappedKey: string; recoveryWrappedKey: string; recoveryAuthKey: string; modeRecord: string }) =>
      request<EncryptionStatus>("POST", "/api/v1/account/e2ee", body),
    replaceRecoveryKey: (body: { proof: CredentialProof; recoveryWrappedKey: string; recoveryAuthKey: string }) =>
      request<void>("PUT", "/api/v1/account/e2ee/recovery", body),
  },

  /** Password reset with the recovery key of an end-to-end account. */
  recovery: {
    key: (username: string, recoveryAuthKey: string) =>
      request<{ userId: string; recoveryWrappedKey: string }>("POST", "/api/v1/auth/recovery/key", { username, recoveryAuthKey }),
    async reset(body: {
      username: string;
      recoveryAuthKey: string;
      newKdf: KdfParamsWire;
      newAuthKey: string;
      newWrappedKey: string;
      newRecoveryWrappedKey: string;
      newRecoveryAuthKey: string;
      twoFactorCode?: string;
    }): Promise<User> {
      const user = await request<User>("POST", "/api/v1/auth/recovery/reset", body);
      await refreshAntiforgeryToken();
      return user;
    },
  },

  /** Signing in with a passkey, and the account's passkeys (lib/passkeys.ts talks to the browser). */
  passkeys: {
    list: () => request<Passkey[]>("GET", "/api/v1/account/passkeys"),
    creationOptions: () => request<PasskeyCreationOptions>("POST", "/api/v1/account/passkeys/options"),
    async add(body: { proof: CredentialProof; challengeId: string; name?: string; credential: NewPasskeyWire }): Promise<Passkey> {
      await confirmWith(body.proof);
      return request<Passkey>("POST", "/api/v1/account/passkeys", body);
    },
    rename: (id: string, name: string) => request<Passkey>("PATCH", `/api/v1/account/passkeys/${id}`, { name }),
    async remove(id: string, proof: CredentialProof): Promise<void> {
      await confirmWith(proof);
      await request<void>("DELETE", `/api/v1/account/passkeys/${id}`, { proof });
    },
    signInOptions: () => request<PasskeyRequestOptions>("POST", "/api/v1/auth/passkey/options"),
    async signIn(body: { challengeId: string; credential: PasskeyAssertionWire; rememberMe: boolean }) {
      const answer = await request<{ user: User; passkeyId: string; wrappedKey: string | null }>("POST", "/api/v1/auth/passkey/login", body);
      await refreshAntiforgeryToken();
      return answer;
    },
    setUnlockKey: (id: string, body: { proof: CredentialProof; wrappedKey: string }) =>
      request<Passkey>("PUT", `/api/v1/account/passkeys/${id}/e2ee`, body),
    unlockKeys: () => request<PasskeyUnlockKey[]>("GET", "/api/v1/account/passkeys/e2ee"),
  },

  /** Optional two-factor sign-in with an authenticator app. */
  twoFactor: {
    status: () => request<TwoFactorStatus>("GET", "/api/v1/account/two-factor"),
    setup: () => request<TwoFactorSetup>("POST", "/api/v1/account/two-factor/setup"),
    /** Turns it on and returns the recovery codes. Other sessions end; this one is signed in again. */
    async enable(body: { proof: CredentialProof; secret: string; code: string }): Promise<string[]> {
      const { codes } = await request<{ codes: string[] }>("POST", "/api/v1/account/two-factor", body);
      await refreshAntiforgeryToken();
      return codes;
    },
    async disable(body: { proof: CredentialProof; code: string }): Promise<void> {
      await confirmWith(body.proof);
      await request<void>("DELETE", "/api/v1/account/two-factor", body);
    },
    async replaceRecoveryCodes(body: { proof: CredentialProof; code: string }): Promise<string[]> {
      await confirmWith(body.proof);
      return (await request<{ codes: string[] }>("POST", "/api/v1/account/two-factor/recovery-codes", body)).codes;
    },
  },

  /** Step-up confirmation: proving inside this session that its owner is present (lib/confirmation.ts). */
  confirmation: {
    status: () => request<ConfirmationStatus>("GET", "/api/v1/auth/confirm"),
    confirm: (body: { proof: CredentialProof } | { code: string } | { challengeId: string; passkey: PasskeyAssertionWire }) =>
      request<ConfirmationStatus>("POST", "/api/v1/auth/confirm", body, true, false),
    passkeyOptions: () => request<PasskeyRequestOptions>("POST", "/api/v1/auth/confirm/passkey-options"),
  },

  /** Changes the name the app shows for this account; an empty name goes back to the username. */
  updateDisplayName: (displayName: string) => request<User>("PUT", "/api/v1/account/display-name", { displayName }),

  /** Deletes every note, tag and file of the account; the account, its keys and settings stay. */
  async deleteAllContent(proof: CredentialProof): Promise<DeletedContent> {
    const deleted = await request<DeletedContent>("DELETE", "/api/v1/account/content", { proof });
    await forgetPendingChanges(); // changes to notes that no longer exist
    await forgetCopy();
    copyChanged();
    return deleted;
  },

  async deleteAccount(proof: CredentialProof): Promise<void> {
    await request<void>("DELETE", "/api/v1/account", { proof });
    await forgetPendingChanges();
    await forgetCopy();
    await refreshAntiforgeryToken();
  },
};
