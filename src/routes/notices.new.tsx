// src/routes/notices.new.tsx
import { createFileRoute } from "@tanstack/react-router";
import { NewNoticeForm } from "@/components/notices/NewNotice";

export const Route = createFileRoute("/notices/new")({
  head: () => ({ meta: [{ title: "New Notice · Admin Services Portal" }] }),
  component: NewNoticeForm,
});
