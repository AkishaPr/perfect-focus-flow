import { useEffect } from "react";
import { toast } from "sonner";
import { useTimer } from "@/lib/focus/store";
import { dueNotifications, type DueNotification } from "@/lib/notifications";
import { useStore } from "@/lib/store";

/**
 * Delivers what the pure engine in lib/notifications.ts says is due.
 *
 * Honest limits: this only works while the app is open (foreground or background
 * tab / Electron window). There is no backend or push service, so a fully closed
 * app and the phone get nothing — that is what the WhatsApp watcher is for.
 *
 * Permission is requested only from the Settings button, never on load.
 * Sent ids live in their own localStorage slice (not StoreData/backups): losing
 * them only risks one repeated alert.
 */

export const SENT_KEY = "alcc:v1:notifications-sent";
const SENT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const TICK_MS = 45_000;

export type PermissionState = NotificationPermission | "unsupported";

export function notificationPermission(): PermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/** Call only from a user click (Settings). Returns the resulting permission. */
export async function requestNotificationPermission(): Promise<PermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

function loadSent(nowMs: number): Record<string, number> {
  try {
    const raw = localStorage.getItem(SENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && nowMs - ts < SENT_KEEP_MS) out[id] = ts;
    }
    return out;
  } catch {
    return {};
  }
}

function saveSent(sent: Record<string, number>) {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  } catch {
    /* private mode / quota: worst case an alert repeats next tick */
  }
}

/**
 * OS notification first, whenever permission is granted — visible or hidden.
 * The old rule (OS only when document.hidden) meant the Settings test, and any
 * alert arriving while she was looking at the app, always became an in-app
 * toast, so Windows notifications appeared to never work. The toast is now
 * only the fallback for no permission / unsupported / constructor failure.
 * Note: on Windows, Electron still needs a Start Menu shortcut whose
 * AppUserModelID matches app.setAppUserModelId() in the main process, or
 * Windows silently drops the toast — see docs/electron-windows-notifications.md.
 */
export function deliver(n: DueNotification) {
  if (notificationPermission() === "granted") {
    try {
      const os = new Notification(n.title, {
        body: n.body,
        tag: n.id,
        requireInteraction: n.priority === "high",
      });
      os.onclick = () => {
        window.focus();
        if (n.url) window.open(n.url, "_blank", "noopener");
        os.close();
      };
      os.onerror = () => toastFallback(n);
      return;
    } catch {
      /* fall through to the toast */
    }
  }
  toastFallback(n);
}

function toastFallback(n: DueNotification) {
  toast(n.title, {
    description: n.body,
    duration: n.priority === "high" ? 20_000 : 10_000,
    ...(n.url
      ? {
          action: {
            label: "Open",
            onClick: () => window.open(n.url, "_blank", "noopener"),
          },
        }
      : {}),
  });
}

/** One check-and-deliver pass. Exported for tests; the component ticks it. */
export function runNotificationCheck(now: Date = new Date()): DueNotification[] {
  if (typeof window === "undefined") return [];
  const { settings, events, tasks, goals, sessions, blocks, marks } = useStore.getState();
  const timer = useTimer.getState().timer;
  const sent = loadSent(now.getTime());
  const due = dueNotifications({
    settings,
    events,
    tasks,
    goals,
    sessions,
    blocks,
    marks,
    activeFocus: timer?.phase === "focus" && timer.runStartedAt !== null,
    now,
    sentIds: Object.keys(sent),
    // TODO: pass settings.breakRanges once muse-break-days merges.
  });
  for (const n of due) {
    deliver(n);
    sent[n.id] = now.getTime();
  }
  if (due.length > 0) saveSent(sent);
  return due;
}

/** Settings "Send test" button: proves the channel the user will actually see. */
export function sendTestNotification() {
  deliver({
    id: `test:${Date.now()}`,
    kind: "digest",
    title: "Perfect Focus Flow notifications work",
    body: "Class, cutoff and morning-digest alerts will look like this.",
    priority: "normal",
  });
}

export function NotificationCenter() {
  useEffect(() => {
    const tick = () => runNotificationCheck();
    tick();
    const id = setInterval(tick, TICK_MS);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return null;
}
