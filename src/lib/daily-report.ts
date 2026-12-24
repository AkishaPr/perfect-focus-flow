import { addDays, eventsOn, studyDayKey, ymd } from "./calendar";
import type { StoreData } from "./types";

/**
 * Daily report to Muse (Akeesha, 2026-12-24): at 03:00 the app pushes a JSON
 * snapshot of the study day that just ended to a PRIVATE GitHub repo, so Muse
 * can read her actual progress. The app repo is public — her data must never
 * go there. The token lives only in this localStorage slice (never in
 * StoreData, so backups/exports cannot leak it) and is sent only to
 * api.github.com. Pure logic here; the scheduler component only ticks.
 */

export const DAILY_REPORT_KEY = "alcc:v1:daily-report";
export const REPORT_HOUR = 3; // study day ends 03:00 (see calendar.ts)

export interface DailyReportConfig {
  enabled: boolean;
  token: string;
  owner: string;
  repo: string;
  /** Study-day date (yyyy-MM-dd) of the last successful send. */
  lastSentDate?: string | undefined;
  lastSentAt?: string | undefined;
  lastError?: string | undefined;
}

export const defaultDailyReportConfig = (): DailyReportConfig => ({
  enabled: false,
  token: "",
  owner: "AkishaPr",
  repo: "perfect-focus-flow-data",
});

export function loadDailyReportConfig(
  storage: Pick<Storage, "getItem"> | undefined = typeof localStorage !== "undefined"
    ? localStorage
    : undefined,
): DailyReportConfig {
  try {
    const raw = storage?.getItem(DAILY_REPORT_KEY);
    if (!raw) return defaultDailyReportConfig();
    const parsed = JSON.parse(raw) as Partial<DailyReportConfig>;
    return { ...defaultDailyReportConfig(), ...parsed };
  } catch {
    return defaultDailyReportConfig();
  }
}

export function saveDailyReportConfig(
  config: DailyReportConfig,
  storage: Pick<Storage, "setItem"> | undefined = typeof localStorage !== "undefined"
    ? localStorage
    : undefined,
): void {
  try {
    storage?.setItem(DAILY_REPORT_KEY, JSON.stringify(config));
  } catch {
    // Storage full/blocked: sending still works this session; status just won't persist.
  }
}

/**
 * The most recent study day that has fully ended at `now`. The study day ends
 * 03:00, so at/after 03:00 yesterday's study day is complete; before 03:00
 * the day before yesterday is the last completed one (catch-up target).
 */
export function latestCompletedStudyDay(now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return ymd(addDays(today, now.getHours() >= REPORT_HOUR ? -1 : -2));
}

/** Report date due to send now, or null when nothing is due. */
export function dueReportDate(now: Date, lastSentDate: string | undefined): string | null {
  const due = latestCompletedStudyDay(now);
  if (lastSentDate && lastSentDate >= due) return null;
  return due;
}

export interface DailySnapshot {
  date: string;
  exportedAt: string;
  tasks: {
    title: string;
    subject: string;
    topic: string;
    type: string;
    deadline?: string | undefined;
    status: string;
    done: boolean;
    completedAt?: string | undefined;
    estimateMin: number;
    importance: number;
  }[];
  sessions: { taskId: string; taskTitle?: string | undefined; start: string; end: string; actualMin: number }[];
  totals: {
    sessionMin: number;
    sessionCount: number;
    tasksDoneThatDay: number;
    tasksOpen: number;
    tasksOverdue: number;
  };
  marks: StoreData["marks"];
  mistakes: StoreData["mistakes"];
  lessonStats: StoreData["lessonStats"];
  goals: StoreData["goals"];
  eventsThatDay: { title: string; kind: string; subject?: string | undefined; start: string; end: string }[];
  settingsSummary: {
    wake: string;
    sleep: string;
    examDate: string;
    targets: StoreData["settings"]["targets"];
    dailyGoalMin: number;
    weeklyGoalMin: number;
  };
}

/** Snapshot of one study day. Never includes the token or report config. */
export function buildSnapshot(data: StoreData, date: string, exportedAt: Date): DailySnapshot {
  const taskTitle = new Map(data.tasks.map((t) => [t.id, t.title]));
  const sessions = data.sessions
    .filter((s) => studyDayKey(new Date(s.start)) === date)
    .map((s) => ({
      taskId: s.taskId,
      taskTitle: taskTitle.get(s.taskId),
      start: s.start,
      end: s.end,
      actualMin: s.actualMin,
    }));
  const dayDate = new Date(`${date}T12:00:00`);
  return {
    date,
    exportedAt: exportedAt.toISOString(),
    tasks: data.tasks.map((t) => ({
      title: t.title,
      subject: t.subject,
      topic: t.topic,
      type: t.type,
      deadline: t.deadline,
      status: t.status,
      done: t.status === "done",
      completedAt: t.completedAt,
      estimateMin: t.estimateMin,
      importance: t.importance,
    })),
    sessions,
    totals: {
      sessionMin: sessions.reduce((sum, s) => sum + s.actualMin, 0),
      sessionCount: sessions.length,
      tasksDoneThatDay: data.tasks.filter(
        (t) => t.completedAt && studyDayKey(new Date(t.completedAt)) === date,
      ).length,
      tasksOpen: data.tasks.filter((t) => t.status !== "done").length,
      tasksOverdue: data.tasks.filter(
        (t) => t.status !== "done" && t.deadline !== undefined && t.deadline < date,
      ).length,
    },
    marks: data.marks,
    mistakes: data.mistakes,
    lessonStats: data.lessonStats,
    goals: data.goals,
    eventsThatDay: eventsOn(data.events, dayDate).map((e) => ({
      title: e.title,
      kind: e.kind,
      subject: e.subject,
      start: e.start,
      end: e.end,
    })),
    settingsSummary: {
      wake: data.settings.wake,
      sleep: data.settings.sleep,
      examDate: data.settings.examDate,
      targets: data.settings.targets,
      dailyGoalMin: data.settings.dailyGoalMin,
      weeklyGoalMin: data.settings.weeklyGoalMin,
    },
  };
}

const toBase64Utf8 = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
};

export type FetchFn = typeof fetch;

/** Create or overwrite one file via the GitHub Contents API (sha when updating). */
export async function putRepoFile(
  config: Pick<DailyReportConfig, "token" | "owner" | "repo">,
  path: string,
  content: string,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/contents/${path}`;
  const headers = {
    Authorization: `Bearer ${config.token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  let sha: string | undefined;
  const existing = await fetchFn(url, { headers });
  if (existing.ok) {
    const body = (await existing.json()) as { sha?: string };
    sha = body.sha;
  } else if (existing.status !== 404) {
    throw new Error(`GitHub check failed (${existing.status}) for ${path}`);
  }
  const res = await fetchFn(url, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: `Daily report ${path}`,
      content: toBase64Utf8(content),
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`GitHub upload failed (${res.status}) for ${path}: ${detail.slice(0, 200)}`);
  }
}

/** Send one snapshot to daily/YYYY-MM-DD.json and latest.json in the private repo. */
export async function sendSnapshot(
  config: DailyReportConfig,
  snapshot: DailySnapshot,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  if (!config.token.trim()) throw new Error("No GitHub token saved in Settings.");
  if (!config.owner.trim() || !config.repo.trim()) throw new Error("Repo owner/name missing.");
  const content = JSON.stringify(snapshot, null, 2);
  await putRepoFile(config, `daily/${snapshot.date}.json`, content, fetchFn);
  await putRepoFile(config, "latest.json", content, fetchFn);
}
