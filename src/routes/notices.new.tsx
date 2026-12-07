// src/routes/notices.new.tsx
import { HiddenGate } from "@/components/HiddenGate";
import { createFileRoute } from "@tanstack/react-router";
import { NewNoticeForm } from "@/components/notices/NewNotice";

export const Route = createFileRoute("/notices/new")({
  head: () => ({ meta: [{ title: "New Notice · Admin Services Portal" }] }),
  // Switched off for now (src/lib/features.ts).
  component: () => <HiddenGate path="/notices"><NewNoticeForm /></HiddenGate>,
});
