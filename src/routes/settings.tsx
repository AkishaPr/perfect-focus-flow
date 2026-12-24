import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import {
  notificationPermission,
  requestNotificationPermission,
  sendTestNotification,
  type PermissionState,
} from "@/components/NotificationCenter";
import { sendDailyReportNow } from "@/components/DailyReportScheduler";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  loadDailyReportConfig,
  saveDailyReportConfig,
  type DailyReportConfig,
} from "@/lib/daily-report";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useNow } from "@/hooks/use-now";
import { autoWeakTopics } from "@/lib/planner";
import { setSoundEnabled, useSoundEnabled } from "@/lib/sound";
import { exportData, migrateWithReport, useStore, defaultSettings } from "@/lib/store";
import { InvalidBackupError, describeReport, isRealDate } from "@/lib/schema";
import {
  SUBJECTS,
  SUBJECT_LABEL,
  type Settings,
  type StoreData,
  type Subject,
  type Weights,
} from "@/lib/types";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — A/L Command Center" },
      {
        name: "description",
        content: "Study windows, focus length, goals, scoring weights and backups.",
      },
      { property: "og:title", content: "Settings — A/L Command Center" },
      {
        property: "og:description",
        content: "Study windows, focus length, goals, scoring weights and backups.",
      },
    ],
  }),
  component: SettingsPage,
});

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEIGHT_LABELS: Record<keyof Weights, string> = {
  deadline: "Deadline urgency",
  overdue: "Overdue",
  importance: "Importance",
  weakTopic: "Weak topic",
  goal: "Weekly goal",
  carryOver: "Carry-over",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function SettingsPage() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const replaceAll = useStore((s) => s.replaceAll);
  const [reportConfig, setReportConfig] = useState<DailyReportConfig>(() =>
    loadDailyReportConfig(),
  );
  const [reportSending, setReportSending] = useState(false);
  const mistakes = useStore((s) => s.mistakes);
  const now = useNow();
  const fromMistakes = autoWeakTopics(mistakes, now);
  const fileRef = useRef<HTMLInputElement>(null);
  const soundOn = useSoundEnabled();
  const [pending, setPending] = useState<StoreData | null>(null);
  const [pendingNotes, setPendingNotes] = useState<string[]>([]);
  const [permission, setPermission] = useState<PermissionState>(() => notificationPermission());
  const [weak, setWeak] = useState<{ subject: Subject; topic: string }>({
    subject: "maths",
    topic: "",
  });

  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    update({ [k]: Math.max(0, Number(e.target.value) || 0) } as Partial<Settings>);

  const windowsErr = settings.studyWindows.some((w) => w.end <= w.start);

  const doExport = () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `al-command-center-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const { data, report } = migrateWithReport(JSON.parse(await f.text()));
      setPending(data);
      setPendingNotes(describeReport(report));
    } catch (e) {
      setPending(null);
      toast.error(
        e instanceof InvalidBackupError
          ? e.message
          : e instanceof SyntaxError
            ? "That file isn't valid JSON."
            : "That file isn't a valid A/L Command Center backup.",
      );
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Personal routine, planner tuning and backups." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Appearance">
          <p className="mb-4 text-sm text-muted-foreground">
            Light is the default. Your choice is remembered in this browser only.
          </p>
          <div className="max-w-xs">
            <ThemeToggle />
          </div>
          <div className="mt-5 flex items-start justify-between gap-4 border-t pt-4">
            <div>
              <Label htmlFor="sound-switch" className="text-sm font-medium">
                Sounds
              </Label>
              <p className="mt-1 text-xs text-muted-foreground">
                A soft click when focus starts, a chime when a block ends and a short phrase when
                you reach a goal. Remembered in this browser only.
              </p>
            </div>
            <Switch id="sound-switch" checked={soundOn} onCheckedChange={setSoundEnabled} />
          </div>
        </Section>

        <Section title="Routine">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Wake time">
              <Input
                type="time"
                value={settings.wake}
                onChange={(e) => update({ wake: e.target.value })}
              />
            </Field>
            <Field label="Sleep time">
              <Input
                type="time"
                value={settings.sleep}
                onChange={(e) => update({ sleep: e.target.value })}
              />
            </Field>
            <Field label="Focus block (min)">
              <Input type="number" value={settings.focusMin} onChange={num("focusMin")} />
            </Field>
            <Field label="Break (min)">
              <Input type="number" value={settings.breakMin} onChange={num("breakMin")} />
            </Field>
            <Field label="Max study per day (min)">
              <Input
                type="number"
                value={settings.maxDailyStudyMin}
                onChange={num("maxDailyStudyMin")}
              />
            </Field>
            <Field label="Timezone">
              <Input
                value={settings.timezone}
                onChange={(e) => update({ timezone: e.target.value })}
              />
            </Field>
            <Field label="Daily goal (min)">
              <Input type="number" value={settings.dailyGoalMin} onChange={num("dailyGoalMin")} />
            </Field>
            <Field label="Weekly goal (min)">
              <Input type="number" value={settings.weeklyGoalMin} onChange={num("weeklyGoalMin")} />
            </Field>
          </div>
        </Section>

        <Section title="Exam & targets">
          <div className="grid grid-cols-2 gap-4">
            <Field label="First day of the A/L">
              <Input
                type="date"
                value={settings.examDate}
                onChange={(e) => {
                  // A cleared or half-typed date is ignored, so a bad value is never saved.
                  if (isRealDate(e.target.value)) update({ examDate: e.target.value });
                }}
              />
            </Field>
          </div>
          <p className="mb-3 mt-5 text-xs text-muted-foreground">
            The mark you are aiming for in each subject (%). Progress shows how far your recent
            papers are from it.
          </p>
          <div className="grid grid-cols-3 gap-4">
            {SUBJECTS.map((sub) => (
              <Field key={sub} label={`${SUBJECT_LABEL[sub]} target (%)`}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={settings.targets[sub]}
                  onChange={(e) =>
                    update({
                      targets: {
                        ...settings.targets,
                        [sub]: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      },
                    })
                  }
                />
              </Field>
            ))}
          </div>
        </Section>

        <Section title="Planner weights">
          <div className="grid grid-cols-2 gap-4">
            {(Object.keys(WEIGHT_LABELS) as (keyof Weights)[]).map((k) => (
              <Field key={k} label={WEIGHT_LABELS[k]}>
                <Input
                  type="number"
                  value={settings.weights[k]}
                  onChange={(e) =>
                    update({
                      weights: {
                        ...settings.weights,
                        [k]: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
            <span>Total: {Object.values(settings.weights).reduce((a, b) => a + b, 0)}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ weights: defaultSettings().weights })}
            >
              Reset weights
            </Button>
          </div>
        </Section>

        <Section title="Study windows">
          <div className="space-y-2">
            {settings.studyWindows.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <select
                  className="h-9 rounded-md border bg-input/30 px-2 text-sm"
                  value={w.day}
                  onChange={(e) => {
                    const next = [...settings.studyWindows];
                    next[i] = { ...w, day: Number(e.target.value) };
                    update({ studyWindows: next });
                  }}
                >
                  {DAYS.map((d, di) => (
                    <option key={d} value={di}>
                      {d}
                    </option>
                  ))}
                </select>
                {(["start", "end"] as const).map((k) => (
                  <Input
                    key={k}
                    type="time"
                    value={w[k]}
                    onChange={(e) => {
                      const next = [...settings.studyWindows];
                      next[i] = { ...w, [k]: e.target.value };
                      update({ studyWindows: next });
                    }}
                  />
                ))}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove window"
                  onClick={() =>
                    update({ studyWindows: settings.studyWindows.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          {windowsErr && (
            <p className="mt-2 text-xs text-destructive">
              A window must end after it starts (no crossing midnight).
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() =>
              update({
                studyWindows: [...settings.studyWindows, { day: 1, start: "16:00", end: "18:00" }],
              })
            }
          >
            <Plus className="h-4 w-4" /> Add window
          </Button>
        </Section>

        <Section title="Weak topics">
          <div className="mb-3 flex flex-wrap gap-2">
            {settings.weakTopics.length === 0 && (
              <p className="text-sm text-muted-foreground">None yet.</p>
            )}
            {settings.weakTopics.map((t, i) => (
              <button
                key={i}
                className="rounded-full border px-3 py-1 text-xs hover:border-destructive"
                onClick={() =>
                  update({ weakTopics: settings.weakTopics.filter((_, j) => j !== i) })
                }
                title="Remove"
              >
                {SUBJECT_LABEL[t.subject]} · {t.topic} ×
              </button>
            ))}
          </div>
          {fromMistakes.length > 0 && (
            <div className="mb-3">
              <p className="mb-1.5 text-xs text-muted-foreground">
                Also treated as weak, from your mistake log (last 4 weeks):
              </p>
              <div className="flex flex-wrap gap-2">
                {fromMistakes.map((t) => (
                  <span
                    key={`${t.subject}-${t.topic}`}
                    className="rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground"
                  >
                    {SUBJECT_LABEL[t.subject]} · {t.topic}
                  </span>
                ))}
              </div>
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!weak.topic.trim()) return;
              update({
                weakTopics: [...settings.weakTopics, { ...weak, topic: weak.topic.trim() }],
              });
              setWeak({ ...weak, topic: "" });
            }}
          >
            <select
              className="h-9 rounded-md border bg-input/30 px-2 text-sm"
              value={weak.subject}
              onChange={(e) => setWeak({ ...weak, subject: e.target.value as Subject })}
            >
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {SUBJECT_LABEL[s]}
                </option>
              ))}
            </select>
            <Input
              placeholder="e.g. Vectors"
              value={weak.topic}
              onChange={(e) => setWeak({ ...weak, topic: e.target.value })}
            />
            <Button type="submit" variant="secondary">
              Add
            </Button>
          </form>
        </Section>

        <Section title="Notifications">
          <p className="mb-4 text-sm text-muted-foreground">
            Smart alerts while the app is open: classes and papers before they start, upload cutoffs
            the evening before and 2 hours before (a date-only deadline counts as 11:59 PM that
            day), and one morning digest at wake time. Nothing fires during quiet hours or a focus
            session, except the last class warning and final cutoff alert. Notifications cannot
            reach a fully closed app or your phone — there is no server behind this app.
          </p>
          {(() => {
            const n = settings.notifications;
            const setN = (patch: Partial<typeof n>) =>
              update({ notifications: { ...n, ...patch } });
            const toggle = (
              id: string,
              label: string,
              hint: string,
              checked: boolean,
              onChange: (v: boolean) => void,
            ) => (
              <div className="flex items-start justify-between gap-4 py-2">
                <div>
                  <Label htmlFor={id} className="text-sm font-medium">
                    {label}
                  </Label>
                  <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
                </div>
                <Switch id={id} checked={checked} onCheckedChange={onChange} />
              </div>
            );
            return (
              <>
                {toggle(
                  "notif-enabled",
                  "Smart notifications",
                  "Master switch for everything below.",
                  n.enabled,
                  (v) => setN({ enabled: v }),
                )}
                {toggle(
                  "notif-class",
                  "Class & paper alerts",
                  "Before each class or paper session starts.",
                  n.classAlerts,
                  (v) => setN({ classAlerts: v }),
                )}
                {toggle(
                  "notif-cutoff",
                  "Upload cutoff alerts",
                  "Evening before, then again 2 hours before the deadline.",
                  n.cutoffAlerts,
                  (v) => setN({ cutoffAlerts: v }),
                )}
                {toggle(
                  "notif-digest",
                  "Morning digest",
                  "One note at wake time: today's classes and due tasks.",
                  n.digest,
                  (v) => setN({ digest: v }),
                )}
                {toggle(
                  "notif-quiet",
                  "Quiet hours",
                  `Silent from sleep (${settings.sleep}) to wake (${settings.wake}); cutoff alerts wait until wake.`,
                  n.quietHoursEnabled,
                  (v) => setN({ quietHoursEnabled: v }),
                )}
                <div className="mt-3 grid grid-cols-2 gap-4 border-t pt-4">
                  <Field label="Class alerts (min before, comma separated)">
                    <Input
                      value={n.classLeadMin.join(", ")}
                      onChange={(e) => {
                        const leads = e.target.value
                          .split(",")
                          .map((x) => Math.round(Number(x.trim())))
                          .filter((x) => Number.isFinite(x) && x > 0 && x <= 1440);
                        if (leads.length > 0)
                          setN({ classLeadMin: [...new Set(leads)].sort((a, b) => b - a) });
                      }}
                    />
                  </Field>
                  <Field label="Cutoff evening alert (hour, day before)">
                    <Input
                      type="number"
                      min={0}
                      max={23}
                      value={n.cutoffEveningHour}
                      onChange={(e) =>
                        setN({
                          cutoffEveningHour: Math.min(
                            23,
                            Math.max(0, Math.round(Number(e.target.value) || 0)),
                          ),
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
                  <span className="text-xs text-muted-foreground">
                    System notifications:{" "}
                    {permission === "unsupported"
                      ? "not supported in this browser"
                      : permission === "granted"
                        ? "allowed"
                        : permission === "denied"
                          ? "blocked in browser settings (in-app alerts still show)"
                          : "not enabled yet"}
                  </span>
                  {permission === "default" && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => setPermission(await requestNotificationPermission())}
                    >
                      Enable system notifications
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={sendTestNotification}>
                    Send test
                  </Button>
                </div>
              </>
            );
          })()}
        </Section>

        <Section title="Daily report to Muse">
          <p className="mb-4 text-sm text-muted-foreground">
            At 3:00 AM the app sends a snapshot of the study day that just ended (tasks,
            sessions, marks, mistakes, lesson stats) to a <strong>private</strong> GitHub repo
            so Muse can see your progress. The app must be open or in the background at 3 AM —
            if it was closed, the report sends on next launch instead. Your token is stored only
            on this device, is never included in backups, and is sent only to GitHub. Never use
            a token that can access the public app repo.
          </p>
          {(() => {
            const save = (patch: Partial<DailyReportConfig>) => {
              const next = { ...reportConfig, ...patch };
              setReportConfig(next);
              saveDailyReportConfig(next);
            };
            return (
              <>
                <div className="flex items-start justify-between gap-4 py-2">
                  <div>
                    <Label htmlFor="daily-report-enabled" className="text-sm font-medium">
                      Send daily report at 3 AM
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Catch-up on next launch if the app was closed at 3 AM.
                    </p>
                  </div>
                  <Switch
                    id="daily-report-enabled"
                    checked={reportConfig.enabled}
                    onCheckedChange={(v) => save({ enabled: v })}
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <Field label="Repo owner">
                    <Input
                      value={reportConfig.owner}
                      onChange={(e) => save({ owner: e.target.value })}
                    />
                  </Field>
                  <Field label="Private repo name">
                    <Input
                      value={reportConfig.repo}
                      onChange={(e) => save({ repo: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="mt-4">
                  <Field label="GitHub token (fine-grained, Contents read/write, this private repo only)">
                    <Input
                      type="password"
                      autoComplete="off"
                      placeholder={reportConfig.token ? "•••••••• saved" : "github_pat_…"}
                      value={reportConfig.token}
                      onChange={(e) => save({ token: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={reportSending || !reportConfig.token.trim()}
                    onClick={async () => {
                      setReportSending(true);
                      try {
                        const date = await sendDailyReportNow();
                        setReportConfig(loadDailyReportConfig());
                        toast.success(`Daily report for ${date} sent.`);
                      } catch (e) {
                        setReportConfig(loadDailyReportConfig());
                        toast.error(
                          e instanceof Error ? e.message : "Daily report failed to send.",
                        );
                      } finally {
                        setReportSending(false);
                      }
                    }}
                  >
                    {reportSending ? "Sending…" : "Send now"}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {reportConfig.lastSentDate
                      ? `Last sent: ${reportConfig.lastSentDate}${
                          reportConfig.lastSentAt
                            ? ` at ${new Date(reportConfig.lastSentAt).toLocaleString()}`
                            : ""
                        }`
                      : "Nothing sent yet."}
                    {reportConfig.lastError ? ` Last error: ${reportConfig.lastError}` : ""}
                  </span>
                </div>
              </>
            );
          })()}
        </Section>

        <Section title="Backup">
          <p className="mb-4 text-sm text-muted-foreground">
            Your data lives only in this browser. It does not sync between devices and is lost if
            you clear site data. Export regularly.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={doExport}>
              <Download className="h-4 w-4" /> Export JSON
            </Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Import JSON
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </div>
          {pending && (
            <div className="mt-4 rounded-md border border-warning/50 bg-warning/10 p-4 text-sm">
              <p className="mb-2 font-medium">Replace all current data with this backup?</p>
              <p className="mb-3 text-muted-foreground">
                {pending.tasks.length} tasks · {pending.events.length} events ·{" "}
                {pending.goals.length} goals · {pending.sessions.length} sessions ·{" "}
                {pending.marks.length} marks
              </p>
              {pendingNotes.length > 0 && (
                <div className="mb-3 text-muted-foreground">
                  <p className="font-medium text-foreground">
                    Some entries can&apos;t be imported:
                  </p>
                  <ul className="list-disc pl-5">
                    {pendingNotes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    replaceAll(pending);
                    setPending(null);
                    setPendingNotes([]);
                    toast.success("Backup restored.");
                  }}
                >
                  Replace
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPending(null);
                    setPendingNotes([]);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
