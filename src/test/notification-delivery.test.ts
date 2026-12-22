import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/lib/focus/store", () => ({ useTimer: { getState: () => ({ timer: null }) } }));
vi.mock("@/lib/store", () => ({
  useStore: { getState: () => ({ settings: {}, events: [], tasks: [] }) },
}));

import { toast } from "sonner";
import { deliver, sendTestNotification } from "@/components/NotificationCenter";

const note = {
  id: "class:x:2026-12-23:5",
  kind: "class" as const,
  title: "Class in 5 min: Physics",
  body: "starts 7:00 PM",
  priority: "high" as const,
};

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static instances: FakeNotification[] = [];
  onclick: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    public title: string,
    public options?: NotificationOptions,
  ) {
    FakeNotification.instances.push(this);
  }
  close() {}
}

afterEach(() => {
  FakeNotification.instances = [];
  FakeNotification.permission = "granted";
  vi.mocked(toast).mockClear();
  // @ts-expect-error test cleanup
  delete window.Notification;
});

describe("notification delivery", () => {
  it("uses an OS notification even while the app is visible (regression: was toast-only)", () => {
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    // @ts-expect-error fake
    window.Notification = FakeNotification;
    deliver(note);
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0]!.title).toBe(note.title);
    expect(FakeNotification.instances[0]!.options?.requireInteraction).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });

  it("Settings test goes through the OS channel when permission is granted", () => {
    // @ts-expect-error fake
    window.Notification = FakeNotification;
    sendTestNotification();
    expect(FakeNotification.instances).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("falls back to the in-app toast without permission", () => {
    FakeNotification.permission = "denied";
    // @ts-expect-error fake
    window.Notification = FakeNotification;
    deliver(note);
    expect(FakeNotification.instances).toHaveLength(0);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("falls back to the toast if the OS notification errors", () => {
    // @ts-expect-error fake
    window.Notification = FakeNotification;
    deliver(note);
    FakeNotification.instances[0]!.onerror?.();
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
