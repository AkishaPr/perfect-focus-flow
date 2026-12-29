export const SUBJECTS = ["maths", "physics", "ict"] as const;
export type Subject = (typeof SUBJECTS)[number];
export const SUBJECT_LABEL: Record<Subject, string> = {
  maths: "Combined Maths",
  physics: "Physics",
  ict: "ICT",
};

export const TASK_TYPES = [
  "homework",
  "paper",
  "revision",
  "chapter",
  "recording",
  "other",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = "todo" | "in_progress" | "done" | "missed" | "deferred";

/** Why marks were lost. Concept gaps and time pressure point at a topic; carelessness is a habit. */
export const MISTAKE_CAUSES = ["concept", "careless", "time"] as const;
export type MistakeCause = (typeof MISTAKE_CAUSES)[number];
export const MISTAKE_CAUSE_LABEL: Record<MistakeCause, string> = {
  concept: "Didn't know / understand it",
  careless: "Careless slip",
  time: "Ran out of time",
};

export interface StudyWindow {
  day: number; // 0=Sun..6=Sat
  start: string; // "HH:mm"
  end: string;
}

export interface Weights {
  deadline: number;
  overdue: number;
  importance: number;
  weakTopic: number;
  goal: number;
  carryOver: number;
}

export interface NotificationSettings {
  /** Master switch for the smart notification system. */
  enabled: boolean;
  /** Class/paper alerts before the start time. */
  classAlerts: boolean;
  /** Upload-cutoff alerts (evening before + 2 hours before a deadline). */
  cutoffAlerts: boolean;
  /** One morning digest at wake time. */
  digest: boolean;
  /** Minutes before a class/paper to alert, e.g. [30, 5]. */
  classLeadMin: number[];
  /** Hour (0-23, previous day) for the evening-before cutoff alert. */
  cutoffEveningHour: number;
  /** Nothing fires between sleep and wake; cutoff alerts defer to wake. */
  quietHoursEnabled: boolean;
}

export interface Settings {
  timezone: string;
  wake: string;
  sleep: string;
  studyWindows: StudyWindow[];
  focusMin: number;
  breakMin: number;
  maxDailyStudyMin: number;
  dailyGoalMin: number;
  weeklyGoalMin: number;
  weights: Weights;
  weakTopics: { subject: Subject; topic: string }[];
  /** First day of the A/L exam, "yyyy-MM-dd". Drives the countdown on Today. */
  examDate: string;
  /** Mark the user is aiming for in each subject, as a percentage (0–100). */
  targets: Record<Subject, number>;
  /** Smart notifications (class/cutoff alerts + morning digest). App-open only. */
  notifications: NotificationSettings;
}

export interface CalEvent {
  id: string;
  title: string;
  kind: "class" | "exam" | "other";
  mode: "online" | "physical";
  subject?: Subject | undefined;
  recurrence: "none" | "weekly";
  date?: string; // yyyy-MM-dd, calendar start date
  weekday?: number; // calendar start weekday
  start: string;
  end: string; // Earlier than start means the following calendar day; equal times are invalid.
}

/** What a synced task came from on a teacher site. */
export const CONTENT_KINDS = [
  "theory",
  "revision",
  "paper",
  "marking",
  "answer-sheet",
  "homework",
  "other",
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export interface Task {
  id: string;
  title: string;
  subject: Subject;
  topic: string;
  type: TaskType;
  estimateMin: number;
  deadline?: string | undefined;
  importance: number;
  splittable: boolean;
  minChunkMin: number;
  status: TaskStatus;
  goalId?: string | undefined;
  carryOverCount: number;
  createdAt: string;
  /** ISO timestamp set when the task is marked done. */
  completedAt?: string | undefined;
  /** Where Muse found this content, e.g. "ap.lk". */
  source?: string | undefined;
  /** Link back to the content on the teacher site. */
  sourceUrl?: string | undefined;
  /** Stable id of the content on the source site; sync dedupes on it. */
  sourceId?: string | undefined;
  contentKind?: ContentKind | undefined;
  /** Relevant detail Muse extracted (lesson scope, paper info, analysis). */
  notes?: string | undefined;
  /** Theory/revision from a teacher: ask about homework when finished. */
  askHomework?: boolean | undefined;
  /** ISO timestamp the homework question was answered (or dismissed). */
  homeworkAskedAt?: string | undefined;
}

/** A Muse sync instruction to move one existing task's deadline; never stored as a task itself. */
export interface TaskUpdate {
  id: string;
  /** Preferred matcher: the task's source-site id. */
  matchSourceId?: string | undefined;
  /** Fallback matcher: exact task title. */
  matchTitle?: string | undefined;
  deadline: string;
  reason?: string | undefined;
}

/** How a weekly goal's progress is counted automatically (no manual ticking). */
export const GOAL_METRICS = ["tasks", "papers", "sessions", "minutes", "recall"] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];

export interface Goal {
  id: string;
  weekStart: string;
  type: TaskType;
  target: number;
  title: string;
  /** Subject the goal is about, when it is subject-specific. */
  subject?: Subject | undefined;
  /**
   * Auto-progress metric. Absent = legacy behaviour (linked done tasks only).
   * "tasks": done tasks matching subject+type (or linked). "papers": timed
   * papers done / marks logged that week. "sessions"/"minutes": logged study
   * sessions for the subject. "recall": done revision tasks for the subject.
   */
  metric?: GoalMetric | undefined;
  /** Why Muse set this goal / what "done" looks like. */
  notes?: string | undefined;
  /** Stable id when Muse synced this goal in; sync dedupes on it. */
  sourceId?: string | undefined;
}

export interface PlanBlock {
  id: string;
  taskId: string;
  date: string;
  start: string;
  end: string;
  status: "planned" | "done" | "missed" | "partial";
}

export interface Session {
  id: string;
  taskId: string;
  /** ISO timestamp the focus segment began. */
  start: string;
  /** ISO timestamp it was logged. */
  end: string;
  /** Minutes actually studied: excludes pauses and breaks. */
  actualMin: number;
  /** The done/partial block this session produced. Lets study time be counted once, not twice. */
  blockId?: string | undefined;
}

export interface PaperMark {
  id: string;
  subject: Subject;
  paperName: string;
  date: string;
  score: number;
  max: number;
  /** Muse's overall analysis of the marked paper, in plain text. */
  analysis?: string | undefined;
  sourceUrl?: string | undefined;
  sourceId?: string | undefined;
  mcqScore?: number | undefined;
  essayScore?: number | undefined;
  rank?: string | undefined;
  classAverage?: number | undefined;
}

/** One question (or part) where marks were lost, logged after a paper. */
export interface Mistake {
  id: string;
  subject: Subject;
  topic: string;
  /** The day the paper was sat, "yyyy-MM-dd". */
  date: string;
  /** Marks lost on this question. Always above zero. */
  marksLost: number;
  cause: MistakeCause;
  /** Which paper it came from. Free text, like `PaperMark.paperName`. */
  paperName?: string | undefined;
  note?: string | undefined;
}

/** Marks available/scored for one question, tagged with its lesson. Synced by Muse per marked paper. */
export interface LessonStat {
  id: string;
  subject: Subject;
  /** Lesson name in Sinhala, as taught. */
  lesson: string;
  /** English lesson name, when known. */
  lessonEn?: string | undefined;
  paperName: string;
  /** The day the paper was sat, "yyyy-MM-dd". */
  date: string;
  /** Question label on the paper, e.g. "Q13". */
  question: string;
  marksAvailable: number;
  marksScored: number;
  /** False when the question was available but not attempted (avoidance signal). */
  attempted: boolean;
}

export interface StoreData {
  version: number;
  settings: Settings;
  events: CalEvent[];
  tasks: Task[];
  goals: Goal[];
  blocks: PlanBlock[];
  sessions: Session[];
  marks: PaperMark[];
  mistakes: Mistake[];
  lessonStats: LessonStat[];
}
