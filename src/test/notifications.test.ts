import { describe, expect, it } from "vitest";
import { dueNotifications, inQuietHours, type NotificationInput } from "@/lib/notifications";
import { defaultSettings, migrate, migrateWithReport, STORE_VERSION } from "@/lib/store";
import type { CalEvent, Settings, Task } from "@/lib/types";

// Tue 22 Dec 2026. Wake 10:45, sleep 02:30 (her real routine: quiet wraps the morning).
const settings = (over: Partial<Settings> = {}): Settings => ({
  ...defaultSettings(),
  wake: "10:45",
  sleep: "02:30",
  ...over,
});
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

const event = (over: Partial<CalEvent> = {}): CalEvent => ({
  id: "e1",
  title: "Physics Theory",
  kind: "class",
  mode: "online",
  subject: "physics",
  recurrence: "none",
  date: "2026-12-22",
  start: "19:00",
  end: "21:00",
  ...over,
});
const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Full Paper 16 upload",
  subject: "physics",
  topic: "",
  type: "paper",
  estimateMin: 180,
  deadline: "2026-12-23",
  importance: 5,
  splittable: false,
  minChunkMin: 60,
  status: "todo",
  carryOverCount: 0,
  createdAt: "2026-12-20T08:00:00.000Z",
  ...over,
});

const run = (over: Partial<NotificationInput> = {}) =>
  dueNotifications({
    settings: settings(),
    events: [],
    tasks: [],
    activeFocus: false,
    now: at(22, 12),
    sentIds: [],
    ...over,
  });

describe("class & paper alerts", () => {
  it("fires the 30-minute lead, then the 5-minute lead, deduped by id", () => {
    const first = run({ events: [event()], now: at(22, 18, 30) });
    expect(first.map((n) => n.id)).toEqual(["class:e1:2026-12-22:30"]);
    expect(first[0]!.title).toContain("in 30 min");
    // Same tick again with the id recorded: nothing.
    expect(run({ events: [event()], now: at(22, 18, 31), sentIds: [first[0]!.id] })).toEqual([]);
    const second = run({ events: [event()], now: at(22, 18, 55), sentIds: [first[0]!.id] });
    expect(second.map((n) => n.id)).toEqual(["class:e1:2026-12-22:5"]);
    expect(second[0]!.priority).toBe("high");
  });

  it("if the app was closed for the 30, only the 5 fires (no stacking)", () => {
    const due = run({ events: [event()], now: at(22, 18, 57) });
    expect(due.map((n) => n.id)).toEqual(["class:e1:2026-12-22:5"]);
  });

  it("never fires after the class has started", () => {
    expect(run({ events: [event()], now: at(22, 19, 1) })).toEqual([]);
  });

  it("expands weekly recurrence and labels exam events as papers", () => {
    // 22 Dec 2026 is a Tuesday (weekday 2).
    const weekly = event({ recurrence: "weekly", weekday: 2, kind: "exam" });
    delete weekly.date;
    const due = run({ events: [weekly], now: at(22, 18, 30) });
    expect(due).toHaveLength(1);
    expect(due[0]!.kind).toBe("paper");
    // Next Tuesday is a different occurrence id.
    const next = run({ events: [weekly], now: at(29, 18, 30) });
    expect(next[0]!.id).toBe("class:e1:2026-12-29:30");
  });

  it("carries a join link from task notes/sourceUrl on cutoffs", () => {
    const due = run({
      tasks: [task({ notes: "Upload at https://ap.lk/paper16 before close." })],
      now: at(22, 20, 0),
    });
    expect(due[0]!.url).toBe("https://ap.lk/paper16");
  });
});

describe("upload cutoffs (date-only deadline = 23:59)", () => {
  it("alerts the evening before at the configured hour", () => {
    expect(run({ tasks: [task()], now: at(22, 19, 59) })).toEqual([]);
    const due = run({ tasks: [task()], now: at(22, 20, 0) });
    expect(due.map((n) => n.id)).toEqual(["cutoff:t1:2026-12-23:evening"]);
  });

  it("alerts again 2 hours before 23:59, and only the final one if evening was missed", () => {
    const due = run({ tasks: [task()], now: at(23, 21, 59) });
    expect(due.map((n) => n.id)).toEqual(["cutoff:t1:2026-12-23:final"]);
    expect(due[0]!.priority).toBe("high");
    expect(run({ tasks: [task()], now: at(24, 0, 1) })).toEqual([]);
  });

  it("ignores done tasks and tasks without deadlines", () => {
    expect(run({ tasks: [task({ status: "done" })], now: at(22, 20) })).toEqual([]);
    expect(run({ tasks: [task({ deadline: undefined })], now: at(22, 20) })).toEqual([]);
  });
});

describe("quiet hours (sleep 02:30 -> wake 10:45)", () => {
  it("wraps overnight", () => {
    const s = settings();
    expect(inQuietHours(s, at(22, 3))).toBe(true);
    expect(inQuietHours(s, at(22, 10, 44))).toBe(true);
    expect(inQuietHours(s, at(22, 10, 45))).toBe(false);
    expect(inQuietHours(s, at(22, 1))).toBe(false); // still up studying
    expect(inQuietHours(s, at(22, 2, 30))).toBe(true);
  });

  it("suppresses class alerts in quiet hours, fires at wake if class is ahead", () => {
    const morning = event({ start: "11:00", end: "12:00" });
    expect(run({ events: [morning], now: at(22, 10, 35) })).toEqual([]);
    const due = run({ events: [morning], now: at(22, 10, 45) });
    expect(due.map((n) => n.id)).toContain("class:e1:2026-12-22:30");
  });

  it("defers a cutoff alert out of quiet hours instead of losing it", () => {
    // Evening hour 03:00 falls inside quiet hours; at wake it is due.
    const s = settings({
      notifications: { ...defaultSettings().notifications, cutoffEveningHour: 3 },
    });
    expect(run({ settings: s, tasks: [task()], now: at(22, 3, 30) })).toEqual([]);
    const due = run({ settings: s, tasks: [task()], now: at(22, 10, 45) });
    expect(due.some((n) => n.id === "cutoff:t1:2026-12-23:evening")).toBe(true);
  });

  it("quiet-hours toggle off means alerts fire at night", () => {
    const s = settings({
      notifications: { ...defaultSettings().notifications, quietHoursEnabled: false },
    });
    const night = event({ start: "04:00", end: "05:00" });
    expect(run({ settings: s, events: [night], now: at(22, 3, 35) })).toHaveLength(1);
  });
});

describe("focus session suppression", () => {
  it("suppresses the 30-minute lead and digest, allows the 5-minute lead", () => {
    expect(run({ events: [event()], now: at(22, 18, 30), activeFocus: true })).toEqual([]);
    expect(run({ events: [event()], now: at(22, 18, 55), activeFocus: true })).toHaveLength(1);
  });

  it("suppresses the evening cutoff alert, allows the final 2-hour one", () => {
    expect(run({ tasks: [task()], now: at(22, 20), activeFocus: true })).toEqual([]);
    expect(run({ tasks: [task()], now: at(23, 22), activeFocus: true })).toHaveLength(1);
  });
});

describe("morning digest", () => {
  const dueToday = task({ id: "t2", title: "Straight Line recording", deadline: "2026-12-22" });
  it("fires once at wake with classes + due tasks, only when non-empty", () => {
    const due = run({ events: [event()], tasks: [dueToday], now: at(22, 10, 45) });
    const digest = due.find((n) => n.kind === "digest");
    expect(digest?.id).toBe("digest:2026-12-22");
    expect(digest?.body).toContain("1 class today");
    expect(digest?.body).toContain("1 task due");
    expect(
      run({ events: [event()], tasks: [dueToday], now: at(22, 11), sentIds: [digest!.id] }).some(
        (n) => n.kind === "digest",
      ),
    ).toBe(false);
    expect(run({ now: at(22, 10, 45) })).toEqual([]); // nothing to say
    expect(run({ events: [event()], now: at(22, 10, 44) })).toEqual([]); // before wake: quiet
  });

  it("does not replay hours later", () => {
    const due = run({ events: [event()], tasks: [dueToday], now: at(22, 16) });
    expect(due.some((n) => n.kind === "digest")).toBe(false);
  });
});

describe("break days and toggles", () => {
  const breakRanges = [{ start: "2026-12-22", end: "2026-12-22", label: "Road trip" }];
  it("suppresses class + digest on a break day, never a cutoff", () => {
    expect(run({ events: [event()], now: at(22, 18, 30), breakRanges })).toEqual([]);
    expect(run({ events: [event()], now: at(22, 10, 45), breakRanges })).toEqual([]);
    const cutoff = run({ tasks: [task()], now: at(22, 20), breakRanges });
    expect(cutoff.map((n) => n.kind)).toEqual(["cutoff"]);
  });

  it("master and per-type toggles silence their alerts", () => {
    const off = settings({
      notifications: { ...defaultSettings().notifications, enabled: false },
    });
    expect(run({ settings: off, events: [event()], now: at(22, 18, 30) })).toEqual([]);
    const noClass = settings({
      notifications: { ...defaultSettings().notifications, classAlerts: false },
    });
    expect(run({ settings: noClass, events: [event()], now: at(22, 18, 30) })).toEqual([]);
    const noCutoff = settings({
      notifications: { ...defaultSettings().notifications, cutoffAlerts: false },
    });
    expect(run({ settings: noCutoff, tasks: [task()], now: at(22, 20) })).toEqual([]);
  });

  it("custom lead times are honoured", () => {
    const s = settings({
      notifications: { ...defaultSettings().notifications, classLeadMin: [60] },
    });
    expect(run({ settings: s, events: [event()], now: at(22, 18, 0) })).toHaveLength(1);
    expect(run({ settings: s, events: [event()], now: at(22, 17, 59) })).toEqual([]);
  });
});

describe("migration: settings.notifications (store v3)", () => {
  it("is store version 4 (v3 added notifications, v4 lessonStats)", () => {
    expect(STORE_VERSION).toBe(4);
  });

  it("a v2 backup without notifications gets defaults, cleanly", () => {
    const { data, report } = migrateWithReport({ version: 2, tasks: [] });
    expect(data.settings.notifications).toEqual(defaultSettings().notifications);
    expect(report.repaired).toEqual([]);
  });

  it("repairs invalid notification fields one by one, keeps valid ones", () => {
    const data = migrate({
      version: 3,
      settings: {
        notifications: {
          enabled: false,
          classAlerts: "yes",
          classLeadMin: [45, -5],
          cutoffEveningHour: 25,
        },
      },
    });
    expect(data.settings.notifications.enabled).toBe(false);
    expect(data.settings.notifications.classAlerts).toBe(true); // reset
    expect(data.settings.notifications.classLeadMin).toEqual([30, 5]); // reset
    expect(data.settings.notifications.cutoffEveningHour).toBe(20); // reset
  });

  it("round-trips custom notification settings", () => {
    const custom = {
      ...defaultSettings().notifications,
      classLeadMin: [60, 15],
      cutoffEveningHour: 21,
      digest: false,
    };
    const data = migrate({ version: 3, settings: { notifications: custom } });
    expect(data.settings.notifications).toEqual(custom);
  });
});
