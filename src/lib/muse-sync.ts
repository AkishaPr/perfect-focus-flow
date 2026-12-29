import { toast } from "sonner";
import { z } from "zod";
import {
  eventSchema,
  goalSchema,
  lessonStatSchema,
  markSchema,
  mistakeSchema,
  taskSchema,
  taskUpdateSchema,
} from "./schema";
import { useStore } from "./store";
import type { CalEvent, Goal, LessonStat, Mistake, PaperMark, Task, TaskUpdate } from "./types";

/**
 * GitHub sync: Muse pushes new classes, papers, tasks and marks into
 * `public/muse-tasks.json` in the repo; the app fetches that file from
 * GitHub on startup (and every 15 minutes while open) and merges anything
 * new into the store.
 *
 * Fetching the repo copy directly is what makes this work in the Electron
 * launcher: Muse can update the file in the repo and the already-built
 * desktop app picks it up on its next launch or poll, with no rebuild.
 * The same-origin copy is only a fallback for offline/dev use. A missing
 * file, a failed fetch or bad JSON is silent: the app just starts with
 * the data it already has.
 *
 * Safety rules:
 * - Nothing already in the store is ever deleted, and incoming items are
 *   only *added* when nothing like them is already there. The one exception
 *   is `taskUpdates`: an explicit instruction to move an existing open
 *   task's deadline (deadline only — never title, status or anything else;
 *   done tasks are never touched).
 * - Dedup: goals by sourceId (else week + title), events by title + date (+ weekday/start when there is no date),
 *   tasks by title + deadline, marks by paper name + date. An incoming item
 *   with an id already in the store is also skipped, so re-importing the
 *   same file never duplicates anything.
 * - Items merged once are remembered in localStorage (`SEEN_KEY`), so if
 *   Akeesha deletes a synced item it is not silently re-added on the next
 *   startup.
 * - Each incoming entry is validated on its own against the app's existing
 *   Zod schemas; one bad entry is skipped, the rest still merge.
 */

/** Repo copy Muse updates. Raw GitHub serves it with CORS, no credentials. */
export const MUSE_SYNC_REMOTE_URL =
  "https://raw.githubusercontent.com/AkishaPr/perfect-focus-flow/main/public/muse-tasks.json";

/** Bundled copy, used only when the repo copy cannot be reached. */
export const MUSE_SYNC_LOCAL_URL = "/muse-tasks.json";

/** How often an open app re-checks for new items Muse pushed. */
export const MUSE_SYNC_POLL_MS = 15 * 60 * 1000;

/** Remote first (cache-busted), bundled copy as fallback. */
export function museSyncUrls(now: number = Date.now()): string[] {
  return [`${MUSE_SYNC_REMOTE_URL}?v=${now}`, MUSE_SYNC_LOCAL_URL];
}

/** Ids already merged once, so a deleted item is not re-added on startup. */
const SEEN_KEY = "alcc:muse-sync:seen";

export interface MuseSyncCounts {
  goals: number;
  events: number;
  tasks: number;
  marks: number;
  mistakes: number;
  lessonStats: number;
  taskUpdates: number;
}

export const emptySyncCounts = (): MuseSyncCounts => ({
  goals: 0,
  events: 0,
  tasks: 0,
  marks: 0,
  mistakes: 0,
  lessonStats: 0,
  taskUpdates: 0,
});

export const totalSynced = (c: MuseSyncCounts): number =>
  c.goals + c.events + c.tasks + c.marks + c.mistakes + c.lessonStats + c.taskUpdates;

export interface MuseSyncInput {
  goals?: Goal[];
  events?: CalEvent[];
  tasks?: Task[];
  marks?: PaperMark[];
  mistakes?: Mistake[];
  lessonStats?: LessonStat[];
  taskUpdates?: TaskUpdate[];
}

export interface MuseSyncExisting {
  goals: Goal[];
  events: CalEvent[];
  tasks: Task[];
  marks: PaperMark[];
  mistakes: Mistake[];
  lessonStats: LessonStat[];
}

/** A goal is "the same" by its Muse source id when it has one, else week + title. */
export const goalKey = (g: Goal): string =>
  g.sourceId ? `src:${g.sourceId}` : `${g.weekStart}|${g.title}`;

/** Same rule the file itself documents: an event is "the same" by title + date. */
export const eventKey = (e: CalEvent): string =>
  `${e.title}|${e.date ?? ""}|${e.weekday ?? ""}|${e.start}`;

/** A task is "the same" by its source-site id when it has one, else title + due date. */
export const taskKey = (t: Task): string =>
  t.sourceId ? `src:${t.source ?? ""}:${t.sourceId}` : `${t.title}|${t.deadline ?? ""}`;

/** A mark is "the same" by its source-site id when it has one, else paper + date. */
export const markKey = (m: PaperMark): string =>
  m.sourceId ? `src:${m.sourceId}` : `${m.paperName}|${m.date}`;

/** A mistake is "the same" by paper + topic + date + marks lost. */
export const mistakeKey = (m: Mistake): string =>
  `${m.paperName ?? ""}|${m.topic}|${m.date}|${m.marksLost}`;

/** A lesson stat is "the same" by paper + question + lesson. */
export const lessonStatKey = (s: LessonStat): string => `${s.paperName}|${s.question}|${s.lesson}`;

/**
 * Pure merge: return only the incoming items that are not already in the
 * store, not already merged once, and not duplicates of each other.
 * Nothing here touches the store, so it is unit-testable.
 */
export function pickNewMuseItems(
  existing: MuseSyncExisting,
  incoming: MuseSyncInput,
  seenIds: ReadonlySet<string>,
): MuseSyncInput {
  const seenGoals = new Set(existing.goals.map(goalKey));
  const seenGoalIds = new Set(existing.goals.map((g) => g.id));
  const seenEvents = new Set(existing.events.map(eventKey));
  const seenEventIds = new Set(existing.events.map((e) => e.id));
  const seenTasks = new Set(existing.tasks.map(taskKey));
  const seenTaskIds = new Set(existing.tasks.map((t) => t.id));
  const seenMarks = new Set(existing.marks.map(markKey));
  const seenMarkIds = new Set(existing.marks.map((m) => m.id));
  const seenMistakes = new Set(existing.mistakes.map(mistakeKey));
  const seenMistakeIds = new Set(existing.mistakes.map((m) => m.id));
  const seenLessonStats = new Set(existing.lessonStats.map(lessonStatKey));
  const seenLessonStatIds = new Set(existing.lessonStats.map((s) => s.id));

  const goals: Goal[] = [];
  for (const g of incoming.goals ?? []) {
    if (seenIds.has(g.id) || seenGoalIds.has(g.id) || seenGoals.has(goalKey(g))) continue;
    seenGoals.add(goalKey(g));
    seenGoalIds.add(g.id);
    goals.push(g);
  }
  const events: CalEvent[] = [];
  for (const e of incoming.events ?? []) {
    if (seenIds.has(e.id) || seenEventIds.has(e.id) || seenEvents.has(eventKey(e))) continue;
    seenEvents.add(eventKey(e));
    seenEventIds.add(e.id);
    events.push(e);
  }
  const tasks: Task[] = [];
  for (const t of incoming.tasks ?? []) {
    if (seenIds.has(t.id) || seenTaskIds.has(t.id) || seenTasks.has(taskKey(t))) continue;
    seenTasks.add(taskKey(t));
    seenTaskIds.add(t.id);
    tasks.push(t);
  }
  const marks: PaperMark[] = [];
  for (const m of incoming.marks ?? []) {
    if (seenIds.has(m.id) || seenMarkIds.has(m.id) || seenMarks.has(markKey(m))) continue;
    seenMarks.add(markKey(m));
    seenMarkIds.add(m.id);
    marks.push(m);
  }
  const mistakes: Mistake[] = [];
  for (const m of incoming.mistakes ?? []) {
    if (seenIds.has(m.id) || seenMistakeIds.has(m.id) || seenMistakes.has(mistakeKey(m))) continue;
    seenMistakes.add(mistakeKey(m));
    seenMistakeIds.add(m.id);
    mistakes.push(m);
  }
  const lessonStats: LessonStat[] = [];
  for (const s of incoming.lessonStats ?? []) {
    if (seenIds.has(s.id) || seenLessonStatIds.has(s.id) || seenLessonStats.has(lessonStatKey(s)))
      continue;
    seenLessonStats.add(lessonStatKey(s));
    seenLessonStatIds.add(s.id);
    lessonStats.push(s);
  }
  return { goals, events, tasks, marks, mistakes, lessonStats };
}

export interface AppliedTaskUpdates {
  /** Copies of the tasks whose deadline changed, ready to upsert. */
  updatedTasks: Task[];
  /** Update ids that matched an open task; remember these as seen. */
  appliedUpdateIds: string[];
}

/**
 * Pure task-deadline updates: match by sourceId first (it beats a title
 * match on a different task), else exact title. Only non-done tasks move,
 * and only their deadline. An update that matches nothing open is NOT
 * reported as applied, so it is not marked seen and can still land if the
 * task is added or reopened later. Already-seen update ids are skipped,
 * which makes re-syncing the same file a no-op.
 */
export function applyTaskUpdates(
  tasks: Task[],
  updates: TaskUpdate[],
  seenIds: ReadonlySet<string>,
): AppliedTaskUpdates {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const changed = new Map<string, Task>();
  const appliedUpdateIds: string[] = [];
  const handled = new Set<string>();
  for (const u of updates) {
    if (seenIds.has(u.id) || handled.has(u.id)) continue;
    handled.add(u.id);
    let matches = u.matchSourceId
      ? [...byId.values()].filter((t) => t.sourceId === u.matchSourceId)
      : [];
    if (matches.length === 0 && u.matchTitle)
      matches = [...byId.values()].filter((t) => t.title === u.matchTitle);
    const open = matches.filter((t) => t.status !== "done");
    if (open.length === 0) continue;
    appliedUpdateIds.push(u.id);
    for (const t of open) {
      if (t.deadline === u.deadline) continue;
      const next = { ...t, deadline: u.deadline };
      byId.set(t.id, next);
      changed.set(t.id, next);
    }
  }
  return { updatedTasks: [...changed.values()], appliedUpdateIds };
}

/** Validate one collection entry-by-entry: a bad entry is skipped, the rest survive. */
function validList<S extends z.ZodTypeAny>(raw: unknown, schema: S): z.output<S>[] {
  if (!Array.isArray(raw)) return [];
  const out: z.output<S>[] = [];
  for (const entry of raw) {
    const r = schema.safeParse(entry);
    if (r.success) out.push(r.data);
  }
  return out;
}

/**
 * Validate a fetched muse-tasks.json: only the `goals`, `events`, `tasks`,
 * `marks`, `mistakes`, `lessonStats` and `taskUpdates` collections are read
 * (blocks/sessions/settings in the file are ignored — sync never touches those). Returns empty collections for
 * anything missing or malformed.
 */
export function parseMuseSyncFile(raw: unknown): Required<MuseSyncInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      goals: [],
      events: [],
      tasks: [],
      marks: [],
      mistakes: [],
      lessonStats: [],
      taskUpdates: [],
    };
  }
  const obj = raw as Record<string, unknown>;
  // The casts bridge zod's optional-as-undefined output and the store
  // types' exactOptionalPropertyTypes; entries were just validated above.
  return {
    goals: validList(obj["goals"], goalSchema) as Goal[],
    events: validList(obj["events"], eventSchema) as CalEvent[],
    tasks: validList(obj["tasks"], taskSchema) as Task[],
    marks: validList(obj["marks"], markSchema) as PaperMark[],
    mistakes: validList(obj["mistakes"], mistakeSchema) as Mistake[],
    lessonStats: validList(obj["lessonStats"], lessonStatSchema) as LessonStat[],
    taskUpdates: validList(obj["taskUpdates"], taskUpdateSchema) as TaskUpdate[],
  };
}

function loadSeenIds(): Set<string> {
  try {
    if (typeof localStorage === "undefined") return new Set();
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SEEN_KEY, JSON.stringify([...ids]));
  } catch {
    /* A failed write must not break startup; the dedup-by-title rule still applies. */
  }
}

function describeCounts(c: MuseSyncCounts): string {
  const parts: string[] = [];
  if (c.goals > 0) parts.push(`${c.goals} weekly goal${c.goals === 1 ? "" : "s"}`);
  if (c.events > 0) parts.push(`${c.events} class${c.events === 1 ? "" : "es"}`);
  if (c.tasks > 0) parts.push(`${c.tasks} task${c.tasks === 1 ? "" : "s"}`);
  if (c.marks > 0) parts.push(`${c.marks} mark${c.marks === 1 ? "" : "s"}`);
  if (c.mistakes > 0) parts.push(`${c.mistakes} mistake${c.mistakes === 1 ? "" : "s"}`);
  if (c.lessonStats > 0)
    parts.push(`${c.lessonStats} lesson stat${c.lessonStats === 1 ? "" : "s"}`);
  if (c.taskUpdates > 0)
    parts.push(`${c.taskUpdates} task deadline update${c.taskUpdates === 1 ? "" : "s"}`);
  return parts.join(", ");
}

/** First reachable copy wins: repo copy, then the bundled fallback. */
async function fetchMuseSyncFile(): Promise<Required<MuseSyncInput> | null> {
  for (const url of museSyncUrls()) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) continue;
      return parseMuseSyncFile(await res.json());
    } catch {
      /* Try the next copy. */
    }
  }
  return null;
}

let syncInFlight: Promise<MuseSyncCounts> | null = null;

/**
 * Fetch muse-tasks.json and merge anything new into the store. Call on the
 * client after the store has hydrated, then on a poll interval. Concurrent
 * calls share one run. Returns how many items were added. Fails silently
 * (missing file, offline, bad JSON, bad entries): the app just starts with
 * the data it already has, and a toast appears only when something was
 * actually added.
 */
export function syncMuseTasks(): Promise<MuseSyncCounts> {
  // Unit tests render the shell too; never hit the network from them.
  if (import.meta.env?.MODE === "test") return Promise.resolve(emptySyncCounts());
  if (!syncInFlight) {
    syncInFlight = runMuseSync().finally(() => {
      syncInFlight = null;
    });
  }
  return syncInFlight;
}

async function runMuseSync(): Promise<MuseSyncCounts> {
  const none = emptySyncCounts();
  try {
    const incoming = await fetchMuseSyncFile();
    if (!incoming) return none;
    if (
      incoming.goals.length === 0 &&
      incoming.events.length === 0 &&
      incoming.tasks.length === 0 &&
      incoming.marks.length === 0 &&
      incoming.mistakes.length === 0 &&
      incoming.lessonStats.length === 0 &&
      incoming.taskUpdates.length === 0
    )
      return none;

    const state = useStore.getState();
    const seen = loadSeenIds();
    const fresh = pickNewMuseItems(state, incoming, seen);
    // Deadline updates apply to tasks already here plus any added this run.
    const applied = applyTaskUpdates(
      [...state.tasks, ...(fresh.tasks ?? [])],
      incoming.taskUpdates,
      seen,
    );
    const counts: MuseSyncCounts = {
      goals: fresh.goals?.length ?? 0,
      events: fresh.events?.length ?? 0,
      tasks: fresh.tasks?.length ?? 0,
      marks: fresh.marks?.length ?? 0,
      mistakes: fresh.mistakes?.length ?? 0,
      lessonStats: fresh.lessonStats?.length ?? 0,
      taskUpdates: applied.appliedUpdateIds.length,
    };
    if (totalSynced(counts) === 0) return none;

    for (const g of fresh.goals ?? []) state.upsertGoal(g);
    for (const e of fresh.events ?? []) state.upsertEvent(e);
    for (const t of fresh.tasks ?? []) state.upsertTask(t);
    for (const t of applied.updatedTasks) state.upsertTask(t);
    for (const m of fresh.marks ?? []) state.upsertMark(m);
    for (const m of fresh.mistakes ?? []) state.upsertMistake(m);
    for (const s of fresh.lessonStats ?? []) state.upsertLessonStat(s);
    for (const g of fresh.goals ?? []) seen.add(g.id);
    for (const e of fresh.events ?? []) seen.add(e.id);
    for (const t of fresh.tasks ?? []) seen.add(t.id);
    for (const m of fresh.marks ?? []) seen.add(m.id);
    for (const m of fresh.mistakes ?? []) seen.add(m.id);
    for (const s of fresh.lessonStats ?? []) seen.add(s.id);
    for (const id of applied.appliedUpdateIds) seen.add(id);
    saveSeenIds(seen);

    toast.success(`Muse added ${describeCounts(counts)} to your planner.`);
    return counts;
  } catch {
    // Offline, missing file, bad JSON: start with existing data, say nothing.
    return none;
  }
}
