import type { Task } from "./types";

/**
 * Homework capture for teacher content: when a theory/revision task Muse
 * synced from a teacher site is finished, the app asks whether homework was
 * given and records each item as its own task. Pure helpers, unit-testable;
 * `HomeworkPrompt` is the dialog that drives them.
 */

/** First finished task still waiting for its homework answer, if any. */
export function pendingHomeworkPrompt(tasks: Task[]): Task | null {
  return tasks.find((t) => t.status === "done" && t.askHomework && !t.homeworkAskedAt) ?? null;
}

export interface HomeworkDraft {
  /** One homework per line. Blank lines are ignored. */
  lines: string;
  estimateMin: number;
  deadline?: string | undefined;
}

/** Turn the dialog's lines into homework tasks inheriting the parent's context. */
export function buildHomeworkTasks(
  parent: Task,
  draft: HomeworkDraft,
  now: Date,
  makeId: () => string,
): Task[] {
  return draft.lines
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((title) => ({
      id: makeId(),
      title,
      subject: parent.subject,
      topic: parent.topic,
      type: "homework" as const,
      estimateMin: Math.max(5, Math.round(draft.estimateMin) || 30),
      deadline: draft.deadline || undefined,
      importance: parent.importance,
      splittable: true,
      minChunkMin: 25,
      status: "todo" as const,
      carryOverCount: 0,
      createdAt: now.toISOString(),
      source: parent.source,
      sourceUrl: parent.sourceUrl,
      contentKind: "homework" as const,
      notes: `Homework from: ${parent.title}`,
      askHomework: false,
    }));
}

/** Default homework deadline: three days after finishing the lesson. */
export function defaultHomeworkDeadline(now: Date): string {
  const d = new Date(now);
  d.setDate(d.getDate() + 3);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
