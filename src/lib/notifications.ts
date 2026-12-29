import { addDays, eventsOn, toMin, ymd } from "./calendar";
import { goalPaceSummary } from "./goals";
import {
  SUBJECT_LABEL,
  type CalEvent,
  type Goal,
  type PaperMark,
  type PlanBlock,
  type Session,
  type Settings,
  type Task,
} from "./types";

/**
 * Smart notifications, as a pure engine: given the planner data and the clock, which
 * notifications are due right now? No React, no timers, no Notification API — the
 * NotificationCenter component ticks, asks here, delivers, and records sent ids.
 *
 * Rules (approved design):
 * - Classes and papers (exam events) alert at each configured lead time (default
 *   30 and 5 minutes before), with a join link when one is known.
 * - A task deadline is an upload cutoff. Deadlines are date-only in this app, so a
 *   deadline means 23:59 that day. Cutoffs alert the evening before (default 20:00)
 *   and again 2 hours before.
 * - One morning digest at wake time: today's classes, tasks due today (or
 *   overdue), and this week's goal pace. Only when there is something to say.
 * - Quiet hours run sleep -> wake and wrap overnight. Nothing fires inside them;
 *   a cutoff alert that falls in quiet hours is not lost — it becomes due at wake
 *   (as long as the cutoff itself is still ahead).
 * - During a focus session everything is suppressed except the last class lead
 *   (<= 5 min) and the 2-hours-before cutoff alert.
 * - Break days suppress class alerts and the digest, never a cutoff.
 *
 * Delivery is app-open only: there is no backend, so nothing here can reach a
 * closed app or a phone. Ids are stable, so the caller can dedupe across ticks
 * and reloads by remembering what it already sent.
 */

export interface BreakRange {
  /** yyyy-MM-dd, inclusive. */
  start: string;
  /** yyyy-MM-dd, inclusive. */
  end: string;
  label?: string;
}

export type NotificationKind = "class" | "paper" | "cutoff" | "digest";

export interface DueNotification {
  /** Stable dedupe id: same alert, same id, across ticks and reloads. */
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Join / source link, when one is known. */
  url?: string;
  priority: "high" | "normal" | "low";
}

export interface NotificationInput {
  settings: Settings;
  events: CalEvent[];
  tasks: Task[];
  /** Weekly goals + activity for the digest pace line. Optional for older callers/tests. */
  goals?: Goal[];
  sessions?: Session[];
  blocks?: PlanBlock[];
  marks?: PaperMark[];
  /** A focus phase is running right now. */
  activeFocus: boolean;
  now: Date;
  /** Ids already delivered; those alerts are not returned again. */
  sentIds: Iterable<string>;
  /**
   * Break / road-trip days. Optional until the break-days feature lands
   * (TODO: wire settings.breakRanges from the unmerged muse-break-days branch;
   * until then the caller passes nothing and no day is a break day).
   */
  breakRanges?: BreakRange[];
}

const MIN_MS = 60_000;
const CUTOFF_FINAL_LEAD_MIN = 120;
/** The digest is a morning note; opening the app hours later shouldn't replay it. */
const DIGEST_WINDOW_MIN = 4 * 60;

const atTime = (date: Date, hhmm: string): Date => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setMinutes(toMin(hhmm));
  return d;
};

const dateOf = (ymdStr: string): Date => new Date(`${ymdStr}T00:00:00`);

/** Is `now` inside the sleep -> wake quiet window? Handles overnight wrap. */
export function inQuietHours(settings: Settings, now: Date): boolean {
  if (!settings.notifications.quietHoursEnabled) return false;
  const sleep = toMin(settings.sleep);
  const wake = toMin(settings.wake);
  if (sleep === wake) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  return sleep < wake ? m >= sleep && m < wake : m >= sleep || m < wake;
}

const isBreakDay = (dateKey: string, ranges: BreakRange[]): boolean =>
  ranges.some((r) => r.start <= dateKey && dateKey <= r.end);

const URL_RE = /https?:\/\/[^\s<>"')]+/;
const extractUrl = (...texts: (string | undefined)[]): string | undefined => {
  for (const t of texts) {
    const m = t?.match(URL_RE);
    if (m) return m[0].replace(/[.,;]+$/, "");
  }
  return undefined;
};

const fmtTime = (d: Date) =>
  d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const openTask = (t: Task) =>
  t.status === "todo" || t.status === "in_progress" || t.status === "deferred";

export function dueNotifications(input: NotificationInput): DueNotification[] {
  const { settings, events, tasks, activeFocus, now } = input;
  const cfg = settings.notifications;
  if (!cfg.enabled) return [];
  const sent = new Set(input.sentIds);
  const breakRanges = input.breakRanges ?? [];
  const quiet = inQuietHours(settings, now);
  const out: DueNotification[] = [];
  const push = (n: DueNotification) => {
    if (!sent.has(n.id)) out.push(n);
  };

  // ---- classes & papers -----------------------------------------------------
  if (cfg.classAlerts && !quiet) {
    const leads = [...new Set(cfg.classLeadMin.filter((m) => m > 0))].sort((a, b) => b - a);
    // Today and tomorrow: a 30-minute lead for an early class fires the night before.
    for (const dayOffset of [0, 1]) {
      const day = addDays(now, dayOffset);
      const dayKey = ymd(day);
      if (isBreakDay(dayKey, breakRanges)) continue;
      for (const event of eventsOn(events, day)) {
        if (event.kind !== "class" && event.kind !== "exam") continue;
        const start = atTime(day, event.start);
        if (now >= start) continue; // alerts are "before", never after it began
        // The most urgent lead that is due and unsent. If the app was closed for
        // the 30-minute alert, only the 5-minute one fires — not both at once.
        const dueLeads = leads.filter((lead) => now.getTime() >= start.getTime() - lead * MIN_MS);
        // Only the most urgent due lead is a candidate: if it was already sent,
        // an older, less urgent lead must not fire late behind it.
        const lead = dueLeads.length > 0 ? Math.min(...dueLeads) : undefined;
        if (lead === undefined || sent.has(`class:${event.id}:${dayKey}:${lead}`)) continue;
        // Focus suppresses everything except the final (<= 5 min) warning.
        if (activeFocus && lead > 5) continue;
        const kind: NotificationKind = event.kind === "exam" ? "paper" : "class";
        const mins = Math.max(1, Math.round((start.getTime() - now.getTime()) / MIN_MS));
        const url = extractUrl(
          (event as CalEvent & { notes?: string }).notes,
          (event as CalEvent & { sourceUrl?: string }).sourceUrl,
        );
        push({
          id: `class:${event.id}:${dayKey}:${lead}`,
          kind,
          title: `${kind === "paper" ? "Paper" : "Class"} in ${mins} min: ${event.title}`,
          body: `${event.subject ? `${SUBJECT_LABEL[event.subject]} · ` : ""}starts ${fmtTime(start)}${event.mode === "online" ? " · online" : ""}`,
          ...(url ? { url } : {}),
          priority: lead <= 5 ? "high" : "normal",
        });
      }
    }
  }

  // ---- upload cutoffs -------------------------------------------------------
  if (cfg.cutoffAlerts) {
    for (const task of tasks) {
      if (!task.deadline || !openTask(task)) continue;
      // Date-only deadline = 23:59 that day (documented in Settings copy).
      const cutoff = atTime(dateOf(task.deadline), "23:59");
      if (now >= cutoff) continue;
      const evening = atTime(addDays(dateOf(task.deadline), -1), "00:00");
      evening.setHours(Math.min(23, Math.max(0, cfg.cutoffEveningHour)), 0, 0, 0);
      const final = new Date(cutoff.getTime() - CUTOFF_FINAL_LEAD_MIN * MIN_MS);
      const eveningId = `cutoff:${task.id}:${task.deadline}:evening`;
      const finalId = `cutoff:${task.id}:${task.deadline}:final`;
      // Most urgent unsent alert wins, so a missed evening alert doesn't stack
      // on top of the final one. Quiet hours defer: nothing returns while quiet,
      // and since unsent ids are not recorded, the alert is due again at wake.
      if (quiet) continue;
      const url = extractUrl(task.notes, task.sourceUrl);
      if (now >= final && !sent.has(finalId)) {
        push({
          id: finalId,
          kind: "cutoff",
          title: `Upload cutoff tonight: ${task.title}`,
          body: `Due by 11:59 PM today (${SUBJECT_LABEL[task.subject]}). About 2 hours left.`,
          ...(url ? { url } : {}),
          priority: "high",
        });
      } else if (now >= evening && !sent.has(eveningId) && !activeFocus) {
        push({
          id: eveningId,
          kind: "cutoff",
          title: `Cutoff tomorrow night: ${task.title}`,
          body: `${SUBJECT_LABEL[task.subject]} · due by 11:59 PM tomorrow. Finish or upload tonight if you can.`,
          ...(url ? { url } : {}),
          priority: "normal",
        });
      }
    }
  }

  // ---- morning digest -------------------------------------------------------
  if (cfg.digest && !quiet && !activeFocus) {
    const todayKey = ymd(now);
    const wakeAt = atTime(now, settings.wake);
    const inWindow = now >= wakeAt && now.getTime() < wakeAt.getTime() + DIGEST_WINDOW_MIN * MIN_MS;
    if (inWindow && !isBreakDay(todayKey, breakRanges)) {
      const todaysClasses = eventsOn(events, now).filter(
        (e) => e.kind === "class" || e.kind === "exam",
      );
      const dueTasks = tasks.filter(
        (t) => openTask(t) && t.deadline !== undefined && t.deadline <= todayKey,
      );
      const pace = goalPaceSummary(
        input.goals ?? [],
        tasks,
        { sessions: input.sessions, blocks: input.blocks, marks: input.marks },
        now,
      );
      if (todaysClasses.length > 0 || dueTasks.length > 0 || pace) {
        const parts: string[] = [];
        if (todaysClasses.length > 0) {
          const first = todaysClasses[0]!;
          parts.push(
            `${todaysClasses.length} class${todaysClasses.length === 1 ? "" : "es"} today, first ${first.title} at ${fmtTime(atTime(now, first.start))}`,
          );
        }
        if (dueTasks.length > 0) {
          const overdue = dueTasks.filter((t) => t.deadline! < todayKey).length;
          parts.push(
            `${dueTasks.length} task${dueTasks.length === 1 ? "" : "s"} due${overdue > 0 ? ` (${overdue} overdue)` : " today"}`,
          );
        }
        if (pace) parts.push(pace);
        push({
          id: `digest:${todayKey}`,
          kind: "digest",
          title: "Today at a glance",
          body: parts.join(" · "),
          priority: "low",
        });
      }
    }
  }

  const rank = { high: 0, normal: 1, low: 2 } as const;
  return out.sort((a, b) => rank[a.priority] - rank[b.priority]);
}
