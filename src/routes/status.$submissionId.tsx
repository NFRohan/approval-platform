import { createFileRoute } from "@tanstack/react-router";
import { RequestPage } from "@/components/cu/RequestPage";

// The page itself lives in RequestPage: the request panel (TaskHost) shows
// the same thing over a list.
export const Route = createFileRoute("/status/$submissionId")({
  head: () => ({
    meta: [{ title: "Submission Status · Admin Services Portal" }],
  }),
  component: StatusPage,
});

function StatusPage() {
  const { submissionId } = Route.useParams();
  return <RequestPage submissionId={submissionId} />;
}
