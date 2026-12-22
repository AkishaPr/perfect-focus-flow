import type { LessonStat, Subject } from "./types";

/**
 * Lesson Strength: how Akeesha is actually doing per lesson, from the marks
 * themselves (her teacher's technique). For every question on a marked paper
 * Muse records the lesson, marks available and marks scored; over a rolling
 * 4-week window each lesson's scored/available percentage classifies it:
 * above 70% good, 30–70% okay, below 30% not good. Pure module, no React.
 */

/** Rolling window, in days, including today. */
export const LESSON_WINDOW_DAYS = 28;
/** Below this many attempted marks available, a percentage is not evidence yet. */
export const MIN_MARKS_FOR_BAND = 40;

export type LessonBand = "good" | "okay" | "not-good" | "not-enough-data" | "no-data";

export const LESSON_BAND_LABEL: Record<LessonBand, string> = {
  good: "Good",
  okay: "Okay",
  "not-good": "Not good",
  "not-enough-data": "Not enough data yet",
  "no-data": "No paper data yet",
};

export interface TaughtLesson {
  subject: Subject;
  lesson: string;
  lessonEn: string;
}

/** Combined Maths lessons taught so far (confirmed by Akeesha, 2026-12-23). */
export const TAUGHT_LESSONS: TaughtLesson[] = [
  { subject: "maths", lesson: "කුලක, තර්කය සහ අසමානතා", lessonEn: "Sets, logic and inequalities" },
  { subject: "maths", lesson: "ශ්‍රිත", lessonEn: "Functions" },
  { subject: "maths", lesson: "ද්විපද ප්‍රසාරණය", lessonEn: "Binomial expansion" },
  { subject: "maths", lesson: "බහුපද", lessonEn: "Polynomials" },
  { subject: "maths", lesson: "ඛණ්ඩාංක ජ්‍යාමිතිය — සරල රේඛාව", lessonEn: "Straight line" },
  { subject: "maths", lesson: "ත්‍රිකෝණමිතිය", lessonEn: "Trigonometry" },
  { subject: "maths", lesson: "සීමා සහ අඛණ්ඩතාව", lessonEn: "Limits and continuity" },
  { subject: "maths", lesson: "අවකලනය", lessonEn: "Differentiation" },
  { subject: "maths", lesson: "අවකලනයේ යෙදීම්", lessonEn: "Applications of differentiation" },
  { subject: "maths", lesson: "දෛශික", lessonEn: "Vectors" },
  { subject: "maths", lesson: "චාලිතය", lessonEn: "Kinematics" },
  { subject: "maths", lesson: "සාපේක්ෂ චලිතය", lessonEn: "Relative motion" },
  { subject: "maths", lesson: "ප්‍රක්ෂේපණ", lessonEn: "Projectiles" },
  { subject: "maths", lesson: "ගතිකය", lessonEn: "Dynamics" },
  { subject: "maths", lesson: "බලවල සමතුලිතතාව", lessonEn: "Equilibrium of forces" },
];

export interface LessonStrength {
  subject: Subject;
  lesson: string;
  lessonEn?: string | undefined;
  /** Attempted questions only: what the percentage is computed from. */
  marksScored: number;
  marksAvailable: number;
  /** Marks available in questions that were not attempted (avoidance signal). */
  unattemptedAvailable: number;
  questions: number;
  /** scored/available as a percentage, or null when nothing was attempted. */
  percent: number | null;
  band: LessonBand;
}

const dayMs = 24 * 60 * 60 * 1000;
const parseDay = (ymd: string): number => {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};
export const toYmd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The band for a percentage with `available` attempted marks behind it. */
export function bandFor(percent: number | null, available: number): LessonBand {
  if (percent === null || available === 0) return "no-data";
  if (available < MIN_MARKS_FOR_BAND) return "not-enough-data";
  if (percent > 70) return "good";
  if (percent >= 30) return "okay";
  return "not-good";
}

/**
 * Aggregate per-question stats into per-lesson strength over the rolling
 * window ending `today` (yyyy-MM-dd, inclusive, LESSON_WINDOW_DAYS long).
 * Taught lessons with no stats in the window are included as gaps.
 * Sorted weakest first (real bands by percentage, then thin data, then gaps).
 */
export function lessonStrength(
  stats: LessonStat[],
  today: string,
  taught: TaughtLesson[] = TAUGHT_LESSONS,
): LessonStrength[] {
  const end = parseDay(today);
  const start = end - (LESSON_WINDOW_DAYS - 1) * dayMs;
  const byKey = new Map<string, LessonStrength>();
  const keyOf = (subject: Subject, lesson: string) => `${subject}|${lesson}`;

  for (const t of taught) {
    byKey.set(keyOf(t.subject, t.lesson), {
      subject: t.subject,
      lesson: t.lesson,
      lessonEn: t.lessonEn,
      marksScored: 0,
      marksAvailable: 0,
      unattemptedAvailable: 0,
      questions: 0,
      percent: null,
      band: "no-data",
    });
  }
  for (const s of stats) {
    const when = parseDay(s.date);
    if (when < start || when > end) continue;
    const key = keyOf(s.subject, s.lesson);
    let row = byKey.get(key);
    if (!row) {
      row = {
        subject: s.subject,
        lesson: s.lesson,
        lessonEn: s.lessonEn,
        marksScored: 0,
        marksAvailable: 0,
        unattemptedAvailable: 0,
        questions: 0,
        percent: null,
        band: "no-data",
      };
      byKey.set(key, row);
    }
    if (!row.lessonEn && s.lessonEn) row.lessonEn = s.lessonEn;
    row.questions += 1;
    if (s.attempted) {
      row.marksAvailable += s.marksAvailable;
      row.marksScored += s.marksScored;
    } else {
      row.unattemptedAvailable += s.marksAvailable;
    }
  }

  const rows = [...byKey.values()];
  for (const row of rows) {
    row.percent = row.marksAvailable > 0 ? (row.marksScored / row.marksAvailable) * 100 : null;
    row.band = bandFor(row.percent, row.marksAvailable);
  }
  const rank: Record<LessonBand, number> = {
    "not-good": 0,
    okay: 1,
    good: 2,
    "not-enough-data": 3,
    "no-data": 4,
  };
  rows.sort(
    (a, b) =>
      rank[a.band] - rank[b.band] ||
      (a.percent ?? 101) - (b.percent ?? 101) ||
      a.lesson.localeCompare(b.lesson),
  );
  return rows;
}
