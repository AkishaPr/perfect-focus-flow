import { describe, expect, it } from "vitest";
import { bandFor, lessonStrength } from "@/lib/lesson-strength";
import { parseMuseSyncFile, pickNewMuseItems } from "@/lib/muse-sync";
import { migrate } from "@/lib/store";
import type { LessonStat } from "@/lib/types";

const stat = (over: Partial<LessonStat> = {}): LessonStat => ({
  id: "s1",
  subject: "maths",
  lesson: "ත්‍රිකෝණමිතිය",
  lessonEn: "Trigonometry",
  paperName: "Phase 2 Paper 17",
  date: "2026-11-30",
  question: "Q13",
  marksAvailable: 150,
  marksScored: 50,
  attempted: true,
  ...over,
});

const TODAY = "2026-12-23";

describe("bandFor (teacher's bands)", () => {
  it("above 70 good, 30-70 okay, below 30 not good", () => {
    expect(bandFor(70.1, 100)).toBe("good");
    expect(bandFor(70, 100)).toBe("okay");
    expect(bandFor(30, 100)).toBe("okay");
    expect(bandFor(29.9, 100)).toBe("not-good");
  });
  it("thin evidence is greyed whatever the percentage", () => {
    expect(bandFor(100, 25)).toBe("not-enough-data");
    expect(bandFor(0, 39)).toBe("not-enough-data");
    expect(bandFor(100, 40)).toBe("good");
  });
  it("no attempted marks is no-data", () => {
    expect(bandFor(null, 0)).toBe("no-data");
  });
});

describe("lessonStrength aggregation", () => {
  it("sums scored/available per lesson across papers (Papers 17+18 trig)", () => {
    const rows = lessonStrength(
      [
        stat(),
        stat({ id: "s2", paperName: "Phase 2 Paper 18", date: "2026-12-08", marksScored: 45 }),
      ],
      TODAY,
    );
    const trig = rows.find((r) => r.lessonEn === "Trigonometry")!;
    expect(trig.marksScored).toBe(95);
    expect(trig.marksAvailable).toBe(300);
    expect(trig.percent).toBeCloseTo(31.67, 1);
    expect(trig.band).toBe("okay");
  });

  it("rolling 28-day window excludes older and future stats", () => {
    const rows = lessonStrength(
      [
        stat({ id: "old", date: "2026-11-25" }), // 28 days before: outside
        stat({ id: "edge", date: "2026-11-26", marksScored: 150 }), // first day in window
        stat({ id: "future", date: "2026-12-24" }),
      ],
      TODAY,
    );
    const trig = rows.find((r) => r.lessonEn === "Trigonometry")!;
    expect(trig.questions).toBe(1);
    expect(trig.percent).toBe(100);
  });

  it("unattempted marks are tracked separately, not in the percentage", () => {
    const rows = lessonStrength(
      [
        stat({ marksScored: 75 }),
        stat({ id: "s2", question: "Q14", attempted: false, marksScored: 0 }),
      ],
      TODAY,
    );
    const trig = rows.find((r) => r.lessonEn === "Trigonometry")!;
    expect(trig.percent).toBe(50);
    expect(trig.unattemptedAvailable).toBe(150);
  });

  it("taught lessons with no stats appear as gaps; weakest sorts first", () => {
    const rows = lessonStrength(
      [
        stat({ marksScored: 15 }), // trig 10% not-good
        stat({
          id: "s2",
          lesson: "බහුපද",
          lessonEn: "Polynomials",
          question: "Q11",
          marksScored: 120,
        }),
      ],
      TODAY,
    );
    expect(rows[0]!.lessonEn).toBe("Trigonometry");
    expect(rows[0]!.band).toBe("not-good");
    const gap = rows.find((r) => r.lessonEn === "Binomial expansion")!;
    expect(gap.band).toBe("no-data");
    expect(gap.percent).toBeNull();
  });
});

describe("lessonStats sync", () => {
  const existing = { goals: [], events: [], tasks: [], marks: [], mistakes: [], lessonStats: [] };

  it("dedupes by paper + question + lesson, and by seen id", () => {
    const first = pickNewMuseItems(existing, { lessonStats: [stat()] }, new Set());
    expect(first.lessonStats).toHaveLength(1);
    const again = pickNewMuseItems(
      { ...existing, lessonStats: first.lessonStats! },
      { lessonStats: [stat({ id: "other-id", marksScored: 99 })] },
      new Set(),
    );
    expect(again.lessonStats).toHaveLength(0);
    const seen = pickNewMuseItems(existing, { lessonStats: [stat()] }, new Set(["s1"]));
    expect(seen.lessonStats).toHaveLength(0);
  });

  it("parse drops bad entries, keeps good ones", () => {
    const parsed = parseMuseSyncFile({
      lessonStats: [
        stat(),
        stat({ id: "bad1", marksScored: 999 }), // scored > available
        stat({ id: "bad2", attempted: false, marksScored: 10 }), // unattempted scoring
        { nope: true },
      ],
    });
    expect(parsed.lessonStats).toHaveLength(1);
    expect(parsed.lessonStats[0]!.id).toBe("s1");
  });

  it("a v3 backup without lessonStats migrates cleanly to v4", () => {
    const data = migrate({ version: 3, tasks: [] });
    expect(data.version).toBe(4);
    expect(data.lessonStats).toEqual([]);
    const withStats = migrate({ version: 4, lessonStats: [stat()] });
    expect(withStats.lessonStats).toHaveLength(1);
  });
});
