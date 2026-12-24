import { describe, expect, it, vi } from "vitest";
import {
  buildSnapshot,
  defaultDailyReportConfig,
  dueReportDate,
  latestCompletedStudyDay,
  putRepoFile,
  sendSnapshot,
} from "@/lib/daily-report";
import { defaultSettings } from "@/lib/store";
import type { StoreData } from "@/lib/types";

const at = (iso: string) => new Date(iso);

describe("daily report due check", () => {
  it("before 3am, yesterday's study day is not complete yet", () => {
    // 01:00 on 25th: last completed study day is the 23rd; already sent => nothing due.
    expect(latestCompletedStudyDay(at("2026-12-25T01:00:00"))).toBe("2026-12-23");
    expect(dueReportDate(at("2026-12-25T01:00:00"), "2026-12-23")).toBeNull();
  });

  it("at/after 3am, yesterday's study day is due", () => {
    expect(dueReportDate(at("2026-12-25T03:00:00"), "2026-12-23")).toBe("2026-12-24");
    expect(dueReportDate(at("2026-12-25T10:45:00"), "2026-12-23")).toBe("2026-12-24");
  });

  it("already sent today => nothing due", () => {
    expect(dueReportDate(at("2026-12-25T10:45:00"), "2026-12-24")).toBeNull();
  });

  it("catch-up: missed days send the latest completed study day on launch", () => {
    expect(dueReportDate(at("2026-12-28T11:00:00"), "2026-12-24")).toBe("2026-12-27");
    expect(dueReportDate(at("2026-12-28T11:00:00"), undefined)).toBe("2026-12-27");
    // Even before 3am, an older missed day is due.
    expect(dueReportDate(at("2026-12-25T01:00:00"), "2026-12-22")).toBe("2026-12-23");
  });
});

const sampleData = (): StoreData => ({
  version: 4,
  settings: defaultSettings(),
  events: [
    {
      id: "e1",
      title: "Physics revision",
      kind: "class",
      mode: "online",
      subject: "physics",
      recurrence: "none",
      date: "2026-12-24",
      start: "19:00",
      end: "21:00",
    },
  ],
  tasks: [
    {
      id: "t1",
      title: "Oscillations Day 1",
      subject: "physics",
      topic: "Waves",
      type: "revision",
      estimateMin: 60,
      deadline: "2026-12-24",
      importance: 4,
      splittable: true,
      minChunkMin: 25,
      status: "done",
      carryOverCount: 0,
      createdAt: "2026-12-24T10:00:00",
      completedAt: "2026-12-25T01:30:00", // after midnight, still the 24th study day
    },
    {
      id: "t2",
      title: "Trig drill",
      subject: "maths",
      topic: "Trigonometry",
      type: "other",
      estimateMin: 45,
      deadline: "2026-12-20",
      importance: 4,
      splittable: true,
      minChunkMin: 25,
      status: "todo",
      carryOverCount: 0,
      createdAt: "2026-12-20T10:00:00",
    },
  ],
  goals: [],
  blocks: [],
  sessions: [
    {
      id: "s1",
      taskId: "t1",
      start: "2026-12-25T00:30:00",
      end: "2026-12-25T01:30:00",
      actualMin: 55,
    },
    {
      id: "s2",
      taskId: "t2",
      start: "2026-12-23T15:00:00",
      end: "2026-12-23T16:00:00",
      actualMin: 60,
    },
  ],
  marks: [],
  mistakes: [],
  lessonStats: [],
});

describe("daily snapshot payload", () => {
  it("contains the study day's sessions/totals and no token anywhere", () => {
    const snapshot = buildSnapshot(sampleData(), "2026-12-24", at("2026-12-25T03:00:00"));
    expect(snapshot.date).toBe("2026-12-24");
    expect(snapshot.sessions).toHaveLength(1);
    expect(snapshot.totals.sessionMin).toBe(55);
    expect(snapshot.totals.tasksDoneThatDay).toBe(1);
    expect(snapshot.totals.tasksOpen).toBe(1);
    expect(snapshot.totals.tasksOverdue).toBe(1);
    expect(snapshot.eventsThatDay.map((e) => e.title)).toEqual(["Physics revision"]);
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain("token");
    expect(json).not.toContain("github_pat");
  });
});

describe("GitHub contents upload", () => {
  const config = { ...defaultDailyReportConfig(), token: "github_pat_test" };

  it("creates a new file without sha", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
    await putRepoFile(config, "daily/2026-12-24.json", "{}", fetchFn as never);
    const [url, init] = fetchFn.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(
      "https://api.github.com/repos/AkishaPr/perfect-focus-flow-data/contents/daily/2026-12-24.json",
    );
    expect(init.method).toBe("PUT");
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body["sha"]).toBeUndefined();
    expect(atob(body["content"] as string)).toBe("{}");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer github_pat_test");
  });

  it("updates an existing file with its sha", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sha: "abc123" }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
    await putRepoFile(config, "latest.json", "{}", fetchFn as never);
    const body = JSON.parse((fetchFn.mock.calls[1] as [string, RequestInit])[1].body as string) as Record<string, unknown>;
    expect(body["sha"]).toBe("abc123");
  });

  it("sendSnapshot writes daily file and latest.json, and refuses without a token", async () => {
    const snapshot = buildSnapshot(sampleData(), "2026-12-24", at("2026-12-25T03:00:00"));
    const fetchFn = vi.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({}),
      text: async () => "",
    }));
    // GET 404 then PUT needs ok; alternate responses.
    let call = 0;
    fetchFn.mockImplementation(async () => {
      call += 1;
      return call % 2 === 1
        ? { ok: false, status: 404, json: async () => ({}), text: async () => "" }
        : { ok: true, status: 201, json: async () => ({}), text: async () => "" };
    });
    await sendSnapshot(config, snapshot, fetchFn as never);
    const urls = fetchFn.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls.some((u) => u.endsWith("daily/2026-12-24.json"))).toBe(true);
    expect(urls.some((u) => u.endsWith("latest.json"))).toBe(true);
    await expect(
      sendSnapshot({ ...config, token: "" }, snapshot, fetchFn as never),
    ).rejects.toThrow(/token/i);
  });
});
