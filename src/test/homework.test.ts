import { describe, expect, it } from "vitest";
import { buildHomeworkTasks, defaultHomeworkDeadline, pendingHomeworkPrompt } from "@/lib/homework";
import type { Task } from "@/lib/types";

const parent = (over: Partial<Task> = {}): Task => ({
  id: "p1",
  title: "Theory - Rotational Motion",
  subject: "physics",
  topic: "Rotational motion",
  type: "chapter",
  estimateMin: 120,
  importance: 4,
  splittable: true,
  minChunkMin: 30,
  status: "done",
  carryOverCount: 0,
  createdAt: "2026-12-14T00:00:00.000Z",
  source: "ap.lk",
  sourceUrl: "https://ap.lk/lesson/9",
  contentKind: "theory",
  askHomework: true,
  ...over,
});

describe("pendingHomeworkPrompt", () => {
  it("asks for a finished theory task that has not been asked about", () => {
    expect(pendingHomeworkPrompt([parent()])?.id).toBe("p1");
  });

  it("does not ask before finishing, after answering, or for ordinary tasks", () => {
    expect(pendingHomeworkPrompt([parent({ status: "todo" })])).toBeNull();
    expect(
      pendingHomeworkPrompt([parent({ homeworkAskedAt: "2026-12-14T10:00:00.000Z" })]),
    ).toBeNull();
    expect(pendingHomeworkPrompt([parent({ askHomework: undefined })])).toBeNull();
  });
});

describe("buildHomeworkTasks", () => {
  it("makes one homework task per non-blank line, inheriting context", () => {
    let n = 0;
    const out = buildHomeworkTasks(
      parent(),
      { lines: "Tute Q12-20\n\n  MCQ set 4  ", estimateMin: 45, deadline: "2026-12-17" },
      new Date("2026-12-14T12:00:00.000Z"),
      () => `h${++n}`,
    );
    expect(out.map((t) => t.title)).toEqual(["Tute Q12-20", "MCQ set 4"]);
    expect(out[0]).toMatchObject({
      subject: "physics",
      topic: "Rotational motion",
      type: "homework",
      contentKind: "homework",
      askHomework: false,
      deadline: "2026-12-17",
      estimateMin: 45,
      source: "ap.lk",
    });
  });

  it("defaults the deadline three days out", () => {
    expect(defaultHomeworkDeadline(new Date(2026, 11, 14))).toBe("2026-12-17");
  });
});
