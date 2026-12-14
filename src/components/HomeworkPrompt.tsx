import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildHomeworkTasks, defaultHomeworkDeadline, pendingHomeworkPrompt } from "@/lib/homework";
import { uid, useStore } from "@/lib/store";
import { SUBJECT_LABEL } from "@/lib/types";

/**
 * Small window that appears when a synced theory/revision task is finished:
 * "Any homework from this?" Each line becomes its own homework task.
 * Answering (or tapping No homework) stamps `homeworkAskedAt` on the parent
 * so it is asked once, however the task was completed.
 */
export function HomeworkPrompt() {
  const tasks = useStore((s) => s.tasks);
  const upsert = useStore((s) => s.upsertTask);
  const parent = pendingHomeworkPrompt(tasks);
  const [lines, setLines] = useState("");
  const [estimateMin, setEstimateMin] = useState(45);
  const [deadline, setDeadline] = useState(() => defaultHomeworkDeadline(new Date()));

  // Fresh form for each parent task that comes up.
  useEffect(() => {
    setLines("");
    setEstimateMin(45);
    setDeadline(defaultHomeworkDeadline(new Date()));
  }, [parent?.id]);

  if (!parent) return null;

  const finish = (withHomework: boolean) => {
    const now = new Date();
    if (withHomework) {
      const homework = buildHomeworkTasks(parent, { lines, estimateMin, deadline }, now, uid);
      for (const t of homework) upsert(t);
      if (homework.length > 0)
        toast.success(`Added ${homework.length} homework task${homework.length === 1 ? "" : "s"}.`);
    }
    upsert({ ...parent, homeworkAskedAt: now.toISOString() });
  };

  const hasLines = lines.split("\n").some((l) => l.trim());

  return (
    <Dialog open onOpenChange={(o) => !o && finish(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Any homework from this?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          You finished <span className="font-medium text-foreground">{parent.title}</span> (
          {SUBJECT_LABEL[parent.subject]}
          {parent.topic ? ` · ${parent.topic}` : ""}). If homework was given, write one item per
          line and each becomes its own task.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="homework-lines">Homework</Label>
          <textarea
            id="homework-lines"
            autoFocus
            rows={4}
            value={lines}
            onChange={(e) => setLines(e.target.value)}
            placeholder={"e.g. Tute questions 12-20\nPast paper MCQ set 4"}
            className="w-full rounded-md border bg-input/30 px-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="homework-estimate">Minutes each</Label>
            <Input
              id="homework-estimate"
              type="number"
              min={5}
              step={5}
              value={estimateMin}
              onChange={(e) => setEstimateMin(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="homework-deadline">Deadline</Label>
            <Input
              id="homework-deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => finish(false)}>
            No homework
          </Button>
          <Button disabled={!hasLines} onClick={() => finish(true)}>
            Add homework
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
