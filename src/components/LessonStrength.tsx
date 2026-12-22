import { useMemo } from "react";
import { PageHeader } from "@/components/AppShell";
import { useNow } from "@/hooks/use-now";
import { studyDayKey } from "@/lib/calendar";
import {
  LESSON_BAND_LABEL,
  LESSON_WINDOW_DAYS,
  MIN_MARKS_FOR_BAND,
  lessonStrength,
  type LessonBand,
  type LessonStrength as Row,
} from "@/lib/lesson-strength";
import { useStore } from "@/lib/store";
import { SUBJECT_LABEL } from "@/lib/types";

const BAR: Record<LessonBand, string> = {
  good: "bg-green-500",
  okay: "bg-amber-500",
  "not-good": "bg-red-500",
  "not-enough-data": "bg-muted-foreground/40",
  "no-data": "bg-muted",
};
const BADGE: Record<LessonBand, string> = {
  good: "border-green-500/50 bg-green-500/10 text-green-700 dark:text-green-400",
  okay: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  "not-good": "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400",
  "not-enough-data": "border-border bg-muted/50 text-muted-foreground",
  "no-data": "border-dashed border-border text-muted-foreground",
};

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function LessonRow({ row }: { row: Row }) {
  const pct = row.percent;
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <span className="font-medium">{row.lesson}</span>
          {row.lessonEn && <span className="text-sm text-muted-foreground"> · {row.lessonEn}</span>}
          <span className="text-xs text-muted-foreground"> · {SUBJECT_LABEL[row.subject]}</span>
        </div>
        <div className="flex items-center gap-2">
          {pct !== null && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {fmt(row.marksScored)}/{fmt(row.marksAvailable)} = {pct.toFixed(1)}%
            </span>
          )}
          <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${BADGE[row.band]}`}>
            {LESSON_BAND_LABEL[row.band]}
          </span>
        </div>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={
          pct === null
            ? `${row.lesson}: no paper data yet`
            : `${row.lesson}: ${pct.toFixed(1)} percent, ${LESSON_BAND_LABEL[row.band]}`
        }
      >
        {pct !== null && (
          <div
            className={`h-full rounded-full ${BAR[row.band]}`}
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        )}
      </div>
      {(row.unattemptedAvailable > 0 || row.band === "not-enough-data") && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {row.band === "not-enough-data" &&
            `Only ${fmt(row.marksAvailable)} marks behind this so far (needs ${MIN_MARKS_FOR_BAND}+) — percentage shown, band not trusted yet. `}
          {row.unattemptedAvailable > 0 &&
            `${fmt(row.unattemptedAvailable)} marks were available in questions not attempted.`}
        </p>
      )}
    </li>
  );
}

/** Lesson Strength tab body. `now` is injectable so tests don't depend on the clock. */
export function LessonStrength({ now: nowOverride }: { now?: Date }) {
  const liveNow = useNow();
  const now = nowOverride ?? liveNow;
  const stats = useStore((s) => s.lessonStats);
  const rows = useMemo(() => lessonStrength(stats, studyDayKey(now)), [stats, now]);
  const withData = rows.filter((r) => r.band !== "no-data");
  const gaps = rows.filter((r) => r.band === "no-data");

  return (
    <>
      <PageHeader
        title="Lesson Strength"
        subtitle={`Marks scored ÷ marks available per lesson, last ${LESSON_WINDOW_DAYS} days. Above 70% good, 30–70% okay, below 30% not good.`}
      />
      {withData.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          No per-question lesson marks yet. When Muse analyses a marked paper, each question's
          lesson and marks land here automatically.
        </div>
      ) : (
        <ul aria-label="Lesson strength" className="divide-y rounded-xl border bg-card shadow-xs">
          {withData.map((row) => (
            <LessonRow key={`${row.subject}|${row.lesson}`} row={row} />
          ))}
        </ul>
      )}
      {gaps.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-sm font-medium text-muted-foreground">
            Taught, but no paper data in the last {LESSON_WINDOW_DAYS} days
          </h2>
          <ul aria-label="Lessons with no data" className="divide-y rounded-xl border bg-card shadow-xs">
            {gaps.map((row) => (
              <LessonRow key={`${row.subject}|${row.lesson}`} row={row} />
            ))}
          </ul>
        </>
      )}
      <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
        Weakest first. A lesson needs {MIN_MARKS_FOR_BAND}+ attempted marks in the window before its
        band is trusted; thinner evidence is greyed. Marks in questions you didn't attempt are
        shown separately — avoiding a lesson is a signal too.
      </p>
    </>
  );
}
