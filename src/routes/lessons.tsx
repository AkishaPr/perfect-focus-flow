import { createFileRoute } from "@tanstack/react-router";
import { LessonStrength } from "@/components/LessonStrength";

export const Route = createFileRoute("/lessons")({
  head: () => ({
    meta: [
      { title: "Lesson Strength — A/L Command Center" },
      {
        name: "description",
        content: "Per-lesson marks scored versus available over the last 4 weeks.",
      },
      { property: "og:title", content: "Lesson Strength — A/L Command Center" },
      {
        property: "og:description",
        content: "Per-lesson marks scored versus available over the last 4 weeks.",
      },
    ],
  }),
  component: LessonStrength,
});
