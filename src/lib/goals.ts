import { addDays, studyDayKey, studyDayStart, weekStart, ymd } from "./calendar";
import { studiedMinOn } from "./planner/studied";
import type { Goal, PaperMark, PlanBlock, Session, Task } from "./types";

export interface GoalProgress {
  done: number;
  linked: number;
  target: number;
  /** 0–100, capped at 100 even when more than the target is done. */
  percent: number;
  /** True when progress is computed from activity, not manual linking. */
  auto: boolean;
}

export interface GoalActivity {
  sessions?: Session[] | undefined;
  blocks?: PlanBlock[] | undefined;
  marks?: PaperMark[] | undefined;
}

/** Inclusive [start, end] yyyy-MM-dd range of a goal's week. */
export function goalWeekRange(goal: Pick<Goal, "weekStart">): { start: string; end: string } {
  const start = new Date(`${goal.weekStart}T00:00:00`);
  return { start: goal.weekStart, end: ymd(addDays(start, 6)) };
}

const inWeek = (day: string | undefined, range: { start: string; end: string }): boolean =>
  day !== undefined && day >= range.start && day <= range.end;

/** Study day a task was completed on (deadline as fallback for older records). */
const completedDay = (t: Task): string | undefined =>
  t.completedAt ? studyDayKey(new Date(t.completedAt)) : t.deadline;

/**
 * A goal's progress. Legacy goals (no metric) count linked tasks marked done,
 * exactly as before. Metric goals count real activity in the goal's week —
 * done tasks, timed papers/marks, logged sessions/minutes, revision (recall)
 * tasks — so nobody has to tick anything by hand. Linked done tasks always
 * count too, so linking a task to a goal still works. Minutes use the one
 * shared definition, `studiedMinOn`, restricted to the goal's subject.
 */
export function goalProgress(goal: Goal, tasks: Task[], activity: GoalActivity = {}): GoalProgress {
  const linkedTasks = tasks.filter((t) => t.goalId === goal.id);
  const linkedDone = linkedTasks.filter((t) => t.status === "done");
  const range = goalWeekRange(goal);
  const subjectOk = (t: Task) => goal.subject === undefined || t.subject === goal.subject;
  const doneInWeek = tasks.filter(
    (t) => t.status === "done" && subjectOk(t) && inWeek(completedDay(t), range),
  );

  let done = linkedDone.length;
  if (goal.metric === "tasks") {
    const ids = new Set(linkedDone.map((t) => t.id));
    for (const t of doneInWeek) if (t.type === goal.type) ids.add(t.id);
    done = ids.size;
  } else if (goal.metric === "papers") {
    const paperTasks = doneInWeek.filter((t) => t.type === "paper").length;
    const marks = (activity.marks ?? []).filter(
      (m) => (goal.subject === undefined || m.subject === goal.subject) && inWeek(m.date, range),
    ).length;
    // A sat paper can appear as both a done task and a logged mark; take the
    // larger count rather than double-counting the same paper.
    done = Math.max(linkedDone.length, paperTasks, marks);
  } else if (goal.metric === "recall") {
    const ids = new Set(linkedDone.map((t) => t.id));
    for (const t of doneInWeek) if (t.type === "revision") ids.add(t.id);
    done = ids.size;
  } else if (goal.metric === "sessions" || goal.metric === "minutes") {
    const subjectTaskIds = new Set(tasks.filter(subjectOk).map((t) => t.id));
    const sessions = (activity.sessions ?? []).filter((s) => subjectTaskIds.has(s.taskId));
    const blocks = (activity.blocks ?? []).filter((b) => subjectTaskIds.has(b.taskId));
    if (goal.metric === "sessions") {
      const inRange = sessions.filter((s) => inWeek(studyDayKey(new Date(s.start)), range));
      done = Math.max(inRange.length, linkedDone.length);
    } else {
      let total = 0;
      for (let i = 0; i < 7; i++) {
        total += studiedMinOn(
          ymd(addDays(new Date(`${range.start}T00:00:00`), i)),
          blocks,
          sessions,
        );
      }
      done = Math.round(total);
    }
  }

  const percent = goal.target > 0 ? Math.min(100, Math.round((done / goal.target) * 100)) : 0;
  return {
    done,
    linked: linkedTasks.length,
    target: goal.target,
    percent,
    auto: goal.metric !== undefined,
  };
}

/** Short pace line for the morning digest, e.g. "Goals: papers 1/1 done · recall 0/2, 2 days left". */
export function goalPaceSummary(
  goals: Goal[],
  tasks: Task[],
  activity: GoalActivity,
  now: Date,
): string | undefined {
  const today = studyDayKey(now);
  const wk = ymd(weekStart(studyDayStart(now)));
  const mine = goals.filter((g) => g.weekStart === wk);
  if (mine.length === 0) return undefined;
  const daysLeft = Math.max(
    0,
    Math.round(
      (new Date(`${goalWeekRange(mine[0]!).end}T00:00:00`).getTime() -
        new Date(`${today}T00:00:00`).getTime()) /
        86_400_000,
    ),
  );
  const progresses = mine.map((g) => goalProgress(g, tasks, activity));
  const parts = mine.map((g, i) => {
    const p = progresses[i]!;
    const label = g.metric ?? g.type;
    return p.done >= p.target
      ? `${label} ${p.done}/${p.target} done`
      : `${label} ${p.done}/${p.target}`;
  });
  const allDone = progresses.every((p) => p.done >= p.target);
  return `Goals: ${parts.join(" · ")}${allDone ? "" : `, ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}`;
}

/** Goals offered in the task editor: the task's deadline week (or this week), plus the currently linked goal. */
export function goalsForTask(
  goals: Goal[],
  task: Pick<Task, "deadline" | "goalId">,
  today = studyDayStart(new Date()),
): Goal[] {
  const ref = task.deadline ? new Date(`${task.deadline}T00:00:00`) : today;
  const wk = ymd(weekStart(ref));
  return goals.filter((g) => g.weekStart === wk || g.id === task.goalId);
}
