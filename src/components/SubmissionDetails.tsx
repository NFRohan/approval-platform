// =====================================================================
// What was asked for: every answer on a request, in the form's order,
// with its files. The request page showed the route, the notes and the
// trail but never the answers themselves — only an approver, expanding
// the card in Pending Approvals, could read them. A partner's email,
// raised as a ticket, was invisible to the person it was raised for.
// =====================================================================

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { db } from "@/lib/db";
import { listAttachments, type AttachmentInfo } from "@/lib/attachment-fn";
import { AttachmentLink } from "@/components/AttachmentLink";
import { formatValue } from "@/components/AnswerValue";

type Field = { field_name: string | null; field_type: string | null; order_index: number | null };
type Value = { field_name: string; value: string | null };

export function SubmissionDetails({ submissionId, formTemplateId }: { submissionId: string; formTemplateId: string | null }) {
  const [rows, setRows] = useState<{ label: string; value: string | null; header: boolean }[] | null>(null);
  const [files, setFiles] = useState<AttachmentInfo[]>([]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [{ data: vals }, { data: fields }, att] = await Promise.all([
        db.from("submission_values").select("field_name, value").eq("submission_id", submissionId),
        formTemplateId
          ? db.from("form_fields").select("field_name, field_type, order_index").eq("form_template_id", formTemplateId).order("order_index")
          : Promise.resolve({ data: [] as Field[] }),
        listAttachments({ data: { submissionId } }).catch(() => [] as AttachmentInfo[]),
      ]);
      if (!live) return;
      const values = (vals ?? []) as Value[];
      const byName = new Map(values.map((v) => [v.field_name, v.value]));
      const out: { label: string; value: string | null; header: boolean }[] = [];
      const seen = new Set<string>();
      for (const f of (fields ?? []) as Field[]) {
        const name = f.field_name ?? "";
        if (!name) continue;
        if (f.field_type === "section_header") { out.push({ label: name, value: null, header: true }); continue; }
        if (!byName.has(name)) continue;
        seen.add(name);
        out.push({ label: name, value: byName.get(name) ?? null, header: false });
      }
      // Answers to questions the form no longer asks (or never asked:
      // a ticket raised from an email, a migrated record) still show.
      for (const v of values) if (!seen.has(v.field_name)) out.push({ label: v.field_name, value: v.value, header: false });
      // A heading with nothing under it says nothing.
      setRows(out.filter((r, i) => !r.header || (out[i + 1] && !out[i + 1].header)));
      setFiles(att);
    })();
    return () => { live = false; };
  }, [submissionId, formTemplateId]);

  if (!rows || rows.length === 0) return null;
  return (
    <div className="rounded-xl bg-white mb-6" style={{ border: "1px solid #E4E4E7" }} data-testid="submission-details">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "#52525B", padding: "14px 16px 6px" }}>
        <FileText size={13} /> Details
      </div>
      <div style={{ paddingBottom: 6 }}>
        {rows.map((r, i) =>
          r.header ? (
            <div key={i} style={{ padding: "12px 16px 4px", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase", color: "#A1A1AA" }}>
              {r.label}
            </div>
          ) : (
            <div key={i} className="flex gap-4 max-sm:flex-col max-sm:gap-1" style={{ padding: "8px 16px", borderTop: "1px solid #F4F4F5", alignItems: "flex-start" }}>
              <div style={{ width: 200, flexShrink: 0, fontSize: 12.5, color: "#71717A", lineHeight: 1.5 }}>{r.label}</div>
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: "#18181B", lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {(() => {
                  const file = files.find((a) => a.field_name === r.label);
                  return file ? <AttachmentLink file={file} /> : formatValue(r.value);
                })()}
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
