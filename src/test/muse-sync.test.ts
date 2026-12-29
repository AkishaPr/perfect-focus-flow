import { describe, expect, it } from "vitest";
import {
  applyTaskUpdates,
  emptySyncCounts,
  museSyncUrls,
  parseMuseSyncFile,
  pickNewMuseItems,
  totalSynced,
  type MuseSyncExisting,
  type MuseSyncInput,
} from "@/lib/muse-sync";
import type { CalEvent, PaperMark, Task, TaskUpdate } from "@/lib/types";

const event = (over: Partial<CalEvent> = {}): CalEvent => ({
  id: "e1",
  title: "Paper 07 MCQ Discussion",
  kind: "class",
  mode: "online",
  subject: "physics",
  recurrence: "none",
  date: "2026-12-11",
  weekday: 5,
  start: "16:00",
  end: "18:00",
  ...over,
});

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "S1 Main Paper 07 Essay - mark it + log 1 mistake",
  subject: "physics",
  topic: "Paper 07 Essay",
  type: "paper",
  estimateMin: 45,
  deadline: "2026-12-11",
  importance: 5,
  splittable: false,
  minChunkMin: 45,
  status: "todo",
  carryOverCount: 0,
  createdAt: "2026-12-11T02:00:00.000Z",
  ...over,
});

const mark = (over: Partial<PaperMark> = {}): PaperMark => ({
  id: "m1",
  subject: "physics",
  paperName: "S1 Main Paper 06",
  date: "2026-12-10",
  score: 46,
  max: 100,
  ...over,
});

const emptyExisting = (): MuseSyncExisting => ({
  goals: [],
  events: [],
  tasks: [],
  marks: [],
  mistakes: [],
  lessonStats: [],
});

describe("pickNewMuseItems", () => {
  it("adds new events, tasks and marks", () => {
    const fresh = pickNewMuseItems(
      emptyExisting(),
      { events: [event()], tasks: [task()], marks: [mark()] },
      new Set(),
    );
    expect(fresh.events).toHaveLength(1);
    expect(fresh.tasks).toHaveLength(1);
    expect(fresh.marks).toHaveLength(1);
  });

  it("skips an event already in the store under a different id (title + date)", () => {
    const existing = emptyExisting();
    existing.events.push(event({ id: "hand-added" }));
    const fresh = pickNewMuseItems(existing, { events: [event()] }, new Set());
    expect(fresh.events).toHaveLength(0);
  });

  it("skips a task already in the store by title + deadline", () => {
    const existing = emptyExisting();
    existing.tasks.push(task({ id: "from-import" }));
    const fresh = pickNewMuseItems(existing, { tasks: [task()] }, new Set());
    expect(fresh.tasks).toHaveLength(0);
  });

  it("skips a mark already in the store by paper + date", () => {
    const existing = emptyExisting();
    existing.marks.push(mark({ id: "hand-added", score: 46 }));
    const fresh = pickNewMuseItems(existing, { marks: [mark()] }, new Set());
    expect(fresh.marks).toHaveLength(0);
  });

  it("skips items merged once before, even if deleted from the store", () => {
    const incoming: MuseSyncInput = { events: [event()], tasks: [task()], marks: [mark()] };
    const fresh = pickNewMuseItems(emptyExisting(), incoming, new Set(["e1", "t1", "m1"]));
    expect(fresh.events).toHaveLength(0);
    expect(fresh.tasks).toHaveLength(0);
    expect(fresh.marks).toHaveLength(0);
  });

  it("keeps a same-title event on a different date", () => {
    const existing = emptyExisting();
    existing.events.push(event({ id: "e0", date: "2026-12-10" }));
    const fresh = pickNewMuseItems(existing, { events: [event()] }, new Set());
    expect(fresh.events).toHaveLength(1);
  });

  it("dedups two identical incoming events, keeping the first", () => {
    const fresh = pickNewMuseItems(
      emptyExisting(),
      { events: [event(), event({ id: "e2" })] },
      new Set(),
    );
    expect(fresh.events).toHaveLength(1);
    expect(fresh.events?.[0]?.id).toBe("e1");
  });
});

describe("parseMuseSyncFile", () => {
  it("validates entries one by one and skips the bad ones", () => {
    const parsed = parseMuseSyncFile({
      version: 2,
      events: [event(), { ...event(), id: "bad", end: "16:00", start: "16:00" }],
      tasks: [task()],
      marks: [{ ...mark(), score: 101 }],
      goals: [],
    });
    expect(parsed.events).toHaveLength(1);
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.marks).toHaveLength(0);
  });

  it("returns empty collections for a missing file shape", () => {
    expect(parseMuseSyncFile(null)).toEqual({
      goals: [],
      events: [],
      tasks: [],
      marks: [],
      mistakes: [],
      lessonStats: [],
      taskUpdates: [],
    });
    expect(parseMuseSyncFile("nope")).toEqual({
      goals: [],
      events: [],
      tasks: [],
      marks: [],
      mistakes: [],
      lessonStats: [],
      taskUpdates: [],
    });
    expect(parseMuseSyncFile({})).toEqual({
      goals: [],
      events: [],
      tasks: [],
      marks: [],
      mistakes: [],
      lessonStats: [],
      taskUpdates: [],
    });
  });
});

describe("counts", () => {
  it("totals correctly", () => {
    expect(totalSynced(emptySyncCounts())).toBe(0);
    expect(
      totalSynced({
        goals: 0,
        events: 2,
        tasks: 1,
        marks: 1,
        mistakes: 1,
        lessonStats: 0,
        taskUpdates: 0,
      }),
    ).toBe(5);
  });
});

describe("museSyncUrls", () => {
  it("checks the repo copy first, cache-busted, then the bundled copy", () => {
    const urls = museSyncUrls(123);
    expect(urls[0]).toBe(
      "https://raw.githubusercontent.com/AkishaPr/perfect-focus-flow/main/public/muse-tasks.json?v=123",
    );
    expect(urls[1]).toBe("/muse-tasks.json");
  });
});

describe("sourceId dedup and mistakes", () => {
  it("skips a task whose sourceId is already in the store, whatever its title", () => {
    const existing = emptyExisting();
    existing.tasks.push(task({ id: "old", source: "ap.lk", sourceId: "lesson-9" }));
    const fresh = pickNewMuseItems(
      existing,
      { tasks: [task({ id: "new", title: "Renamed", source: "ap.lk", sourceId: "lesson-9" })] },
      new Set(),
    );
    expect(fresh.tasks).toHaveLength(0);
  });

  it("merges mistakes once and dedupes by paper, topic, date and marks lost", () => {
    const mistake = {
      id: "x1",
      subject: "physics" as const,
      topic: "Rotational motion",
      date: "2026-12-10",
      marksLost: 8,
      cause: "concept" as const,
      paperName: "S1 Main Paper 06",
    };
    const first = pickNewMuseItems(emptyExisting(), { mistakes: [mistake] }, new Set());
    expect(first.mistakes).toHaveLength(1);
    const existing = emptyExisting();
    existing.mistakes.push(mistake);
    const second = pickNewMuseItems(existing, { mistakes: [{ ...mistake, id: "x2" }] }, new Set());
    expect(second.mistakes).toHaveLength(0);
  });
});

describe("taskUpdates", () => {
  const update = (over: Partial<TaskUpdate> = {}): TaskUpdate => ({
    id: "u1",
    matchTitle: task().title,
    deadline: "2026-12-28",
    reason: "Extended 7 days",
    ...over,
  });

  it("moves an open matching task's deadline and nothing else", () => {
    const before = task();
    const r = applyTaskUpdates([before], [update()], new Set());
    expect(r.appliedUpdateIds).toEqual(["u1"]);
    expect(r.updatedTasks).toHaveLength(1);
    expect(r.updatedTasks[0]).toEqual({ ...before, deadline: "2026-12-28" });
  });

  it("never touches a done task, and does not consume the update", () => {
    const r = applyTaskUpdates([task({ status: "done" })], [update()], new Set());
    expect(r.updatedTasks).toHaveLength(0);
    expect(r.appliedUpdateIds).toHaveLength(0);
  });

  it("skips a non-matching update without consuming it", () => {
    const r = applyTaskUpdates([task()], [update({ matchTitle: "Some other task" })], new Set());
    expect(r.updatedTasks).toHaveLength(0);
    expect(r.appliedUpdateIds).toHaveLength(0);
  });

  it("is idempotent: a seen update id never re-applies", () => {
    const first = applyTaskUpdates([task()], [update()], new Set());
    const seen = new Set(first.appliedUpdateIds);
    const moved = first.updatedTasks[0]!;
    const again = applyTaskUpdates([{ ...moved, deadline: "2027-01-05" }], [update()], seen);
    expect(again.updatedTasks).toHaveLength(0);
    expect(again.appliedUpdateIds).toHaveLength(0);
  });

  it("sourceId beats a title match on a different task", () => {
    const bySource = task({ id: "a", title: "Renamed", sourceId: "lesson-9" });
    const byTitle = task({ id: "b" });
    const r = applyTaskUpdates(
      [bySource, byTitle],
      [update({ matchSourceId: "lesson-9" })],
      new Set(),
    );
    expect(r.updatedTasks.map((t) => t.id)).toEqual(["a"]);
    expect(r.updatedTasks[0]?.deadline).toBe("2026-12-28");
  });

  it("drops invalid taskUpdates entries one by one when parsing", () => {
    const parsed = parseMuseSyncFile({
      taskUpdates: [
        update(),
        { id: "bad-date", matchTitle: "x", deadline: "2026-02-30" },
        { id: "no-matcher", deadline: "2026-12-28" },
        { matchTitle: "x", deadline: "2026-12-28" },
      ],
    });
    expect(parsed.taskUpdates).toHaveLength(1);
    expect(parsed.taskUpdates[0]?.id).toBe("u1");
  });
});
