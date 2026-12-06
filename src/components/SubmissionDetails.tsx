// =====================================================================
// What was asked for: every answer on a request, in the form's order,
// with its files. The request page showed the route, the notes and the
// trail but never the answers themselves — only an approver, expanding
// the card in Pending Approvals, could read them. A partner's email,
// raised as a ticket, was invisible to the person it was raised for.
// =====================================================================

import { useEffect, useState } from "react";
import { ChevronDown, FileText } from "lucide-react";
import { db } from "@/lib/db";
import { listAttachments, type AttachmentInfo } from "@/lib/attachment-fn";
import { AttachmentLink } from "@/components/AttachmentLink";
import { formatValue } from "@/components/AnswerValue";

type Field = { field_name: string | null; field_type: string | null; order_index: number | null };
type Value = { field_name: string; value: string | null };

export function SubmissionDetails({ submissionId, formTemplateId }: { submissionId: string; formTemplateId: string | null }) {
  const [rows, setRows] = useState<{ label: string; value: string | null; header: boolean }[] | null>(null);
  const [files, setFiles] = useState<AttachmentInfo[]>([]);
  const [open, setOpen] = useState(false);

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
  const answers = rows.filter((r) => !r.header).length;
  return (
    <section className="bg-white mb-4" style={{ border: "1px solid #EAEAEC", borderRadius: 14, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" }} data-testid="submission-details" data-open={open ? "true" : "false"}>
      {/* Folded by default: the page leads with the route and the decision,
          and the answers open on a click. */}
      <button type="button" aria-expanded={open} aria-controls={`details-${submissionId}`} onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full text-left cursor-pointer hover:bg-[#FAFBFC]"
        style={{ padding: "14px 18px", border: 0, borderBottom: open ? "1px solid #EEF0F4" : "1px solid transparent", background: "transparent", fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>
        <FileText size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Details
        <span style={{ fontSize: 12.5, fontWeight: 400, color: "#9A9AA3" }}>
          {answers} {answers === 1 ? "answer" : "answers"}{files.length ? ` · ${files.length} ${files.length === 1 ? "file" : "files"}` : ""}
        </span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, fontWeight: 400, color: "#6B6B76" }}>
          {open ? "Hide" : "Show"}
          <ChevronDown size={15} strokeWidth={1.8} style={{ transition: "transform .15s", transform: open ? "rotate(180deg)" : "none" }} />
        </span>
      </button>
      {/* Two answers to a row, as the design lays them out; a long one, or a
          section heading, takes the row to itself. */}
      <div id={`details-${submissionId}`} hidden={!open} className="grid grid-cols-1 sm:grid-cols-2" style={open ? undefined : { display: "none" }}>
        {rows.map((r, i) => {
          if (r.header) {
            return (
              <div key={i} className="sm:col-span-2" style={{ padding: "14px 18px 4px", fontSize: 13, fontWeight: 500, color: "#0F0F12", borderTop: i ? "1px solid #EEF0F4" : undefined }}>
                {r.label}
              </div>
            );
          }
          const long = (r.value ?? "").length > 70 || (r.value ?? "").includes(String.fromCharCode(10));
          return (
            <div key={i} className={long ? "sm:col-span-2" : undefined} style={{ padding: "12px 18px", borderTop: "1px solid #F2F4F7", minWidth: 0 }}>
              <div style={{ fontSize: 12.5, color: "#6B6B76", lineHeight: 1.45 }}>{r.label}</div>
              <div style={{ marginTop: 2, fontSize: 13.5, color: "#0F0F12", lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {(() => {
                  const file = files.find((a) => a.field_name === r.label);
                  return file ? <AttachmentLink file={file} /> : formatValue(r.value);
                })()}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
