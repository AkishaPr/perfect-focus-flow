import { describe, expect, it } from "vitest";
import { goalPaceSummary, goalProgress } from "@/lib/goals";
import { parseMuseSyncFile, pickNewMuseItems } from "@/lib/muse-sync";
import { dueNotifications } from "@/lib/notifications";
import { defaultSettings } from "@/lib/store";
import type { Goal, PaperMark, Session, Task } from "@/lib/types";

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Task",
  subject: "physics",
  topic: "",
  type: "revision",
  estimateMin: 60,
  importance: 3,
  splittable: true,
  minChunkMin: 25,
  status: "todo",
  carryOverCount: 0,
  createdAt: "2026-12-28T08:00:00.000Z",
  ...over,
});
const goal = (over: Partial<Goal> = {}): Goal => ({
  id: "g1",
  weekStart: "2026-12-28",
  type: "paper",
  target: 1,
  title: "1 timed Physics paper",
  subject: "physics",
  metric: "papers",
  sourceId: "muse-goal:2026-12-28:physics-paper",
  ...over,
});
const session = (over: Partial<Session> = {}): Session => ({
  id: "s1",
  taskId: "t1",
  start: "2026-12-29T14:00:00",
  end: "2026-12-29T15:00:00",
  actualMin: 60,
  ...over,
});
const mark = (over: Partial<PaperMark> = {}): PaperMark => ({
  id: "m1",
  subject: "physics",
  paperName: "Full Paper 17",
  date: "2026-12-30",
  score: 40,
  max: 100,
  ...over,
});

describe("auto goal progress", () => {
  it("papers: counts a done paper task or a logged mark, not both twice", () => {
    const donePaper = task({
      id: "p1",
      type: "paper",
      status: "done",
      completedAt: "2026-12-30T10:00:00",
    });
    expect(goalProgress(goal(), [donePaper], { marks: [mark()] })).toMatchObject({
      done: 1,
      percent: 100,
      auto: true,
    });
    expect(goalProgress(goal(), [], { marks: [mark()] }).done).toBe(1);
    // Outside the week / wrong subject does not count.
    expect(goalProgress(goal(), [], { marks: [mark({ date: "2026-12-20" })] }).done).toBe(0);
    expect(goalProgress(goal(), [], { marks: [mark({ subject: "ict" })] }).done).toBe(0);
  });

  it("recall: counts done revision tasks for the subject in the week", () => {
    const g = goal({ metric: "recall", type: "revision", target: 2 });
    const tasks = [
      task({ id: "a", status: "done", completedAt: "2026-12-29T20:00:00" }),
      task({ id: "b", subject: "ict", status: "done", completedAt: "2026-12-29T20:00:00" }),
      task({ id: "c", status: "todo" }),
    ];
    expect(goalProgress(g, tasks)).toMatchObject({ done: 1, percent: 50 });
  });

  it("sessions/minutes: counts logged study for the subject only", () => {
    const tasks = [task({ id: "phy" }), task({ id: "ict1", subject: "ict" })];
    const sessions = [
      session({ id: "s1", taskId: "phy", actualMin: 90 }),
      session({ id: "s2", taskId: "ict1", actualMin: 45 }),
      session({ id: "s3", taskId: "phy", start: "2027-01-05T14:00:00", actualMin: 30 }),
    ];
    expect(goalProgress(goal({ metric: "sessions", target: 3 }), tasks, { sessions }).done).toBe(1);
    expect(goalProgress(goal({ metric: "minutes", target: 180 }), tasks, { sessions }).done).toBe(
      90,
    );
  });

  it("legacy goals without a metric still count linked done tasks only", () => {
    const g = goal({ metric: undefined, subject: undefined });
    const tasks = [
      task({ id: "a", goalId: "g1", status: "done" }),
      task({ id: "b", type: "paper", status: "done", completedAt: "2026-12-30T10:00:00" }),
    ];
    expect(goalProgress(g, tasks, { marks: [mark()] })).toMatchObject({ done: 1, auto: false });
  });

  it("pace summary names done/remaining goals and days left", () => {
    const goals = [
      goal(),
      goal({ id: "g2", metric: "recall", type: "revision", target: 2, title: "2 recall" }),
    ];
    const line = goalPaceSummary(goals, [], { marks: [mark()] }, new Date("2027-01-01T11:00:00"));
    expect(line).toBe("Goals: papers 1/1 done · recall 0/2, 2 days left");
    expect(goalPaceSummary([], [], {}, new Date("2027-01-01T11:00:00"))).toBeUndefined();
  });
});

describe("goals sync", () => {
  it("parses synced goals and dedupes by sourceId / seen id", () => {
    const parsed = parseMuseSyncFile({ goals: [goal(), { ...goal(), id: "bad", metric: "nope" }] });
    expect(parsed.goals).toHaveLength(1);
    const existing = { goals: [], events: [], tasks: [], marks: [], mistakes: [], lessonStats: [] };
    const first = pickNewMuseItems(existing, { goals: parsed.goals }, new Set());
    expect(first.goals).toHaveLength(1);
    const again = pickNewMuseItems(
      { ...existing, goals: first.goals! },
      { goals: [goal({ id: "other-id" })] },
      new Set(),
    );
    expect(again.goals).toHaveLength(0);
    expect(pickNewMuseItems(existing, { goals: parsed.goals }, new Set(["g1"])).goals).toHaveLength(
      0,
    );
  });
});

describe("morning digest goal pace", () => {
  it("includes the pace line even with no classes or due tasks", () => {
    const settings = defaultSettings();
    settings.wake = "10:45";
    settings.sleep = "02:30";
    settings.notifications.enabled = true;
    settings.notifications.digest = true;
    const due = dueNotifications({
      settings,
      events: [],
      tasks: [],
      goals: [goal({ weekStart: "2026-12-28" })],
      marks: [mark()],
      activeFocus: false,
      now: new Date("2026-12-30T11:00:00"),
      sentIds: [],
    });
    const digest = due.find((n) => n.kind === "digest");
    expect(digest?.body).toContain("Goals: papers 1/1 done");
  });
});
