import type { PushDevice, Reminder, ReminderRepeat } from "../types";
import { request } from "./request";
import { readWithoutCopy, settle } from "./saving";

/** Reminders and push notifications (lib/api.ts joins every area into `api`). */
export const remindersApi = {
  reminders: {
    list: () => readWithoutCopy<Reminder[]>("/api/v1/reminders"),
    // A note written here may not be on the server yet: its kept changes are sent first.
    set: async (noteId: string, at: string, timeZone: string, repeat: ReminderRepeat) => {
      await settle(noteId);
      return request<Reminder>("PUT", `/api/v1/notes/${noteId}/reminder`, { at, timeZone, repeat });
    },
    remove: (noteId: string) => request<void>("DELETE", `/api/v1/notes/${noteId}/reminder`),
  },
  push: {
    key: () => request<{ publicKey: string }>("GET", "/api/v1/push/key"),
    devices: () => request<PushDevice[]>("GET", "/api/v1/account/push-subscriptions"),
    subscribe: (subscription: { endpoint: string; p256dh: string; auth: string; name: string }) =>
      request<PushDevice>("POST", "/api/v1/account/push-subscriptions", subscription),
    unsubscribe: (id: string) => request<void>("DELETE", `/api/v1/account/push-subscriptions/${id}`),
    test: (id: string) => request<void>("POST", `/api/v1/account/push-subscriptions/${id}/test`),
  },
};
