// Approval steps as the lists and counts read them: without the steps of an
// area that is switched off (a notice's, while the Notice Board is hidden;
// src/lib/features.ts), so no count promises something that cannot be opened.
import { db } from "@/lib/db";
import { areaOff } from "@/lib/features";

export function approvalSteps() {
  const q = db.from("approval_requests");
  return areaOff("notices") ? q.is("notice_id", null) : q;
}
