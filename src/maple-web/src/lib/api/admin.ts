import type {
  AdminUser,
  AuditFilter,
  BackupCheck,
  BackupSettings,
  BackupStatus,
  AuditPage,
  AuditVerification,
  CompactResult,
  InstanceSettings,
  InstanceStorage,
  UserRole,
} from "../types";
import { request } from "./request";

/** Instance administration (lib/api.ts joins every area into `api`). */
export const adminApi = {
  admin: {
    settings: () => request<InstanceSettings>("GET", "/api/v1/admin/settings"),
    /** Replaces all the settings, so send every field. */
    updateSettings: (settings: InstanceSettings) => request<InstanceSettings>("PUT", "/api/v1/admin/settings", settings),
    users: () => request<AdminUser[]>("GET", "/api/v1/admin/users"),
    audit: (filter: AuditFilter, before?: number | null) =>
      request<AuditPage>("GET", `/api/v1/admin/audit?filter=${filter}&limit=50${before ? `&before=${before}` : ""}`),
    /** Checks the audit log's hash chain and names the first entry that was changed or follows a deleted one. */
    verifyAudit: () => request<AuditVerification>("GET", "/api/v1/admin/audit/verify"),
    updateUser: (id: string, changes: { isDisabled?: boolean; role?: UserRole; turnOffTwoFactor?: boolean }) =>
      request<void>("PATCH", `/api/v1/admin/users/${id}`, changes),
    deleteUser: (id: string) => request<void>("DELETE", `/api/v1/admin/users/${id}`),
    /** The instance's totals on its data volume; never another account's usage. */
    storage: () => request<InstanceStorage>("GET", "/api/v1/admin/storage"),
    /** Replaces the app's icon with a PNG, JPEG or WebP image (at most 256 KB). */
    setIcon: (image: Blob) => request<void>("PUT", "/api/v1/admin/branding/icon", image),
    /** Goes back to the maple leaf. */
    removeIcon: () => request<void>("DELETE", "/api/v1/admin/branding/icon"),
    /** Rebuilds the database without the space deleted content left behind. */
    compactDatabase: () => request<CompactResult>("POST", "/api/v1/admin/storage/compact"),
    /** The scheduled backup to the folder Docker mounts (MAPLE_BACKUP_DIR). */
    backup: {
      status: () => request<BackupStatus>("GET", "/api/v1/admin/backup"),
      /** Turns daily backups on, or changes their time or the read-back check. */
      save: (settings: BackupSettings) => request<BackupSettings>("PUT", "/api/v1/admin/backup", settings),
      /** Turns daily backups off; files in the folder are kept. */
      turnOff: () => request<void>("DELETE", "/api/v1/admin/backup"),
      /** Writes, reads back and deletes a small test file in the folder. */
      check: () => request<BackupCheck>("POST", "/api/v1/admin/backup/check"),
      run: () => request<void>("POST", "/api/v1/admin/backup/run"),
      stop: () => request<void>("POST", "/api/v1/admin/backup/stop"),
    },
  },
};
