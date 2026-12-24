import { useEffect, useRef } from "react";
import {
  buildSnapshot,
  dueReportDate,
  latestCompletedStudyDay,
  loadDailyReportConfig,
  saveDailyReportConfig,
  sendSnapshot,
} from "@/lib/daily-report";
import { exportData } from "@/lib/store";

/**
 * Sends the daily snapshot to Muse's private repo at/after 03:00 local.
 * Honest limit: the app must be open or in the background at 3am; if it was
 * closed, the missed report sends on next launch (catch-up). Failures are
 * recorded in the config slice for Settings to show and retried each minute.
 */

let sending = false;

/** Send one report date now; updates last-sent/error status. Throws on failure. */
export async function sendDailyReport(date: string): Promise<void> {
  const config = loadDailyReportConfig();
  try {
    await sendSnapshot(config, buildSnapshot(exportData(), date, new Date()));
    saveDailyReportConfig({
      ...config,
      lastSentDate: date,
      lastSentAt: new Date().toISOString(),
      lastError: undefined,
    });
  } catch (e) {
    saveDailyReportConfig({
      ...config,
      lastError: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }
}

/** "Send now" test: sends the latest completed study day regardless of schedule. */
export async function sendDailyReportNow(): Promise<string> {
  const date = latestCompletedStudyDay(new Date());
  await sendDailyReport(date);
  return date;
}

export function DailyReportScheduler() {
  const tickRef = useRef<() => void>(() => {});
  tickRef.current = () => {
    if (sending) return;
    const config = loadDailyReportConfig();
    if (!config.enabled || !config.token.trim()) return;
    const due = dueReportDate(new Date(), config.lastSentDate);
    if (!due) return;
    sending = true;
    sendDailyReport(due)
      .catch(() => {
        // Error recorded for Settings; retried next tick/startup.
      })
      .finally(() => {
        sending = false;
      });
  };

  useEffect(() => {
    tickRef.current(); // catch-up on startup
    const id = setInterval(() => tickRef.current(), 60_000);
    return () => clearInterval(id);
  }, []);

  return null;
}
