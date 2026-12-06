// =====================================================================
// Form Builder, step 4: Review. The whole form on one page before it goes
// live — its settings, its fields, who approves it and who is told — each
// with a way back to the step that sets it. Publishing happens here.
// Everything is read back from what the earlier steps saved, so what is
// shown is what employees will get.
// =====================================================================

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { LoadingRows } from "@/components/Loading";
import { NoFormChosen } from "@/components/builder/NoFormChosen";
import { BuilderChrome, PrimaryButton, SecondaryButton } from "@/components/builder/BuilderChrome";
import { useBuilderAccess } from "@/components/builder/access";
import { DEFAULT_LABELS, PALETTE } from "@/components/builder/palette";
import { CONDITION_OPS, ROLE_OPTIONS } from "@/components/builder/stages";
import { ruleRole } from "@/lib/routing";

const search = (s: Record<string, unknown>): { templateId?: string } =>
  typeof s.templateId === "string" && s.templateId ? { templateId: s.templateId } : {};

export const Route = createFileRoute("/builder/review")({
  validateSearch: search,
  head: () => ({ meta: [{ title: "Review · Form Builder" }] }),
  component: Page,
});

function Page() {
  const { templateId } = Route.useSearch();
  return templateId ? <ReviewStep templateId={templateId} /> : <NoFormChosen step="review" />;
}

// The palette's name for a field type; the kinds it has no card for (filled
// in from the requester's record) by their default label.
const KIND_LABEL: Record<string, string> = { ...DEFAULT_LABELS, ...Object.fromEntries(PALETTE.flatMap((s) => s.items.map((i) => [i.kind, i.label]))) };
const CLASSIFICATION: Record<string, string> = { budgetary: "Budgetary", non_budgetary: "Non-budgetary", regulatory: "Regulatory", operational: "Operational" };
const EVENT_LABEL: Record<string, string> = { raised: "raised", approved: "approved", rejected: "rejected", document_added: "document added", document_revised: "document revised" };
const ROLE_LABEL: Record<string, string> = {
  ...Object.fromEntries(ROLE_OPTIONS.map((r) => [r.value, r.label])),
  slab_finance: "Finance, by amount band",
  submitter: "The requester",
  creator: "Form creator",
  approver_manager: "The approver's line manager",
};
const opLabel = (op: string) => CONDITION_OPS.find((o) => o.value === op)?.label ?? op;

type Field = { id: string; field_name: string | null; field_type: string | null; is_required: boolean | null; field_config: { options?: string[]; helper?: string } | null };
type Rule = {
  approver_user_id: string | null; label: string | null; step_index: number | null; stage_label: string | null; quorum: number | null;
  lane: string | null; deadline_days: number | null; require_signature: boolean | null; is_auto_added: boolean | null;
  condition: { field?: string; op?: string; value?: string } | null;
};
type Notify = { notifyee_user_id: string | null; label: string | null; is_auto_added: boolean | null; events: string[] | null; condition: { field?: string; op?: string; value?: string } | null };
type Slab = { min_amount: number; approver_user_id: string };
type Tpl = {
  name: string; status: string | null; classification: string | null; keywords: string[] | null; forward_within_line: boolean | null;
  audience_departments: string[] | null; audience_roles: string[] | null; followup_template_id: string | null;
};

function ReviewStep({ templateId }: { templateId: string }) {
  const navigate = useNavigate();
  const access = useBuilderAccess(templateId);
  const [data, setData] = useState<{
    tpl: Tpl | null; fields: Field[]; rules: Rule[]; notify: Notify[]; slabs: Slab[];
    names: Record<string, string>; roleNames: Record<string, string>; followup: string | null;
  } | null>(null);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [t, f, r, n, s, e, ro] = await Promise.all([
        db.from("form_templates").select("name, status, classification, keywords, forward_within_line, audience_departments, audience_roles, followup_template_id").eq("id", templateId).maybeSingle(),
        db.from("form_fields").select("id, field_name, field_type, is_required, field_config").eq("form_template_id", templateId).order("order_index"),
        db.from("approval_rules").select("approver_user_id, label, step_index, stage_label, quorum, lane, deadline_days, require_signature, is_auto_added, condition, position")
          .eq("form_template_id", templateId).order("step_index").order("position"),
        db.from("notification_rules").select("notifyee_user_id, label, is_auto_added, events, condition").eq("form_template_id", templateId),
        db.from("approval_slabs").select("min_amount, approver_user_id").eq("form_template_id", templateId).order("order_index"),
        db.from("employees").select("employee_id, name"),
        db.from("roles").select("id, name"),
      ]);
      const tpl = (t.data ?? null) as Tpl | null;
      let followup: string | null = null;
      if (tpl?.followup_template_id) {
        const { data: fu } = await db.from("form_templates").select("name").eq("id", tpl.followup_template_id).maybeSingle();
        followup = (fu as { name?: string } | null)?.name ?? null;
      }
      if (!live) return;
      setData({
        tpl,
        fields: (f.data ?? []) as Field[],
        rules: (r.data ?? []) as Rule[],
        notify: (n.data ?? []) as Notify[],
        slabs: (s.data ?? []) as Slab[],
        names: Object.fromEntries(((e.data ?? []) as { employee_id: string; name: string }[]).map((x) => [x.employee_id, x.name])),
        roleNames: Object.fromEntries(((ro.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name])),
        followup,
      });
    })();
    return () => { live = false; };
  }, [templateId]);

  const questions = (data?.fields ?? []).filter((f) => f.field_type !== "section_header");
  const canPublish = access === "full" && questions.length > 0;

  async function handlePublish() {
    if (access !== "full") { navigate({ to: "/forms" }); return; }
    if (!questions.length) { toast.error("Add at least one field before publishing."); return; }
    setPublishing(true);
    const { error } = await db.from("form_templates").update({ status: "published" }).eq("id", templateId);
    setPublishing(false);
    if (error) { toast.error("Failed to publish form: " + error.message); return; }
    toast.success("Form published. Employees can now submit.");
    navigate({ to: "/forms" });
  }

  const person = (id: string | null) => (id ? data?.names[id] ?? id : "Unassigned");
  const who = (label: string | null, userId: string | null) => {
    const role = ruleRole(label);
    if (role?.startsWith("team:")) {
      const [, kind, rest] = /^team:(dept|role|email):(.*)$/.exec(role) ?? [];
      return kind === "dept" ? `Everyone in ${rest}` : kind === "role" ? `Everyone holding the ${rest} role` : `Email ${rest}`;
    }
    if (role && ROLE_LABEL[role]) return ROLE_LABEL[role];
    return person(userId);
  };
  const cond = (c: { field?: string; op?: string; value?: string } | null) =>
    c?.field ? `only when ${c.field} ${opLabel(c.op ?? "eq")}${["empty", "not_empty"].includes(c.op ?? "") ? "" : ` ${c.value ?? ""}`}` : null;

  // Approval stages, in order; within a stage, people on a named track go in turn.
  const stages = (() => {
    const by = new Map<number, Rule[]>();
    for (const r of data?.rules ?? []) {
      const k = r.step_index ?? 0;
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(r);
    }
    return [...by.entries()].sort(([a], [b]) => a - b).map(([, rs]) => rs);
  })();

  return (
    <BuilderChrome formId={templateId}
      step={4}
      formName={data?.tpl?.name ?? ""}
      rightActions={
        <>
          <SecondaryButton onClick={() => navigate({ to: "/builder/notifications", search: { templateId } })}>← Back</SecondaryButton>
          <PrimaryButton onClick={handlePublish} disabled={publishing || (access === "full" && !canPublish)}>
            {publishing ? "Publishing…" : access === "full" ? "Publish Form" : "Done"}
          </PrimaryButton>
        </>
      }
    >
      <div className="scroll-thin flex-1 overflow-auto" style={{ minWidth: 0 }} data-testid="builder-review">
        {!data ? (
          <div style={{ maxWidth: 860, margin: "0 auto" }}><LoadingRows rows={4} height={90} /></div>
        ) : (
          <div className="flex flex-col" style={{ gap: 14, maxWidth: 860, margin: "0 auto", paddingBottom: 24 }}>
            <div style={{ padding: "2px 2px 0" }}>
              <div style={{ fontSize: 15, fontWeight: 500, color: "#0F0F12" }}>Review before publishing</div>
              <div style={{ fontSize: 13, color: "#6B6B76", marginTop: 3 }}>
                This is the form employees will fill in, who approves it and who hears about it.
                {data.tpl?.status === "published" ? " It is already published; publishing again puts these changes live." : ""}
              </div>
            </div>

            {!questions.length && (
              <div role="alert" style={{ padding: "10px 14px", borderRadius: 10, background: "#FBF3EC", border: "1px solid #EFDCCB", fontSize: 13, color: "#844506" }}>
                The form has no fields yet. Add at least one before publishing.
              </div>
            )}

            <Card title="Form settings" edit={{ to: "/builder", templateId }} testId="review-settings">
              <Rows rows={[
                ["Who can raise it", (() => {
                  const parts = [
                    ...(data.tpl?.audience_departments ?? []),
                    ...(data.tpl?.audience_roles ?? []).map((id) => data.roleNames[id] ?? id),
                  ];
                  return parts.length ? parts.join(", ") : "Everybody";
                })()],
                ["After approval", data.followup ? `${data.followup} follows` : "Nothing follows"],
                ["Classification", data.tpl?.classification ? CLASSIFICATION[data.tpl.classification] ?? data.tpl.classification : "Not classified"],
                ["Keywords", data.tpl?.keywords?.length ? data.tpl.keywords.join(", ") : "None"],
                ["Forwarding", data.tpl?.forward_within_line ? "Within the requester's reporting line" : "To anybody"],
              ]} />
            </Card>

            <Card title="Fields" count={questions.length} edit={{ to: "/builder", templateId }} testId="review-fields">
              {data.fields.length === 0 ? <Empty>No fields.</Empty> : (
                <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {data.fields.map((f) => f.field_type === "section_header" ? (
                    <li key={f.id} style={{ padding: "12px 16px 4px", fontSize: 12, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase", color: "#6B6B76", borderTop: "1px solid #F2F4F7" }}>
                      {f.field_name}
                    </li>
                  ) : (
                    <li key={f.id} className="flex items-start" style={{ gap: 12, padding: "10px 16px", borderTop: "1px solid #F2F4F7" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, color: "#0F0F12" }}>
                          {f.field_name}
                          {f.is_required && <span style={{ color: "#0F0F12", marginLeft: 3 }} title="Required">*</span>}
                        </div>
                        {(f.field_config?.options?.length ?? 0) > 0 && (
                          <div style={{ fontSize: 12, color: "#6B6B76", marginTop: 2, overflowWrap: "anywhere" }}>{f.field_config!.options!.join(" · ")}</div>
                        )}
                      </div>
                      <span style={{ flexShrink: 0, fontSize: 12, color: "#3F3F46", background: "#F1F3F6", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>
                        {KIND_LABEL[f.field_type ?? ""] ?? f.field_type}
                      </span>
                      <span style={{ flexShrink: 0, width: 62, textAlign: "right", fontSize: 12, color: f.is_required ? "#27272A" : "#9A9AA3" }}>
                        {f.is_required ? "Required" : "Optional"}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <Card title="Approvals" count={stages.length} countLabel={stages.length === 1 ? "stage" : "stages"} edit={{ to: "/builder/approvers", templateId }} testId="review-approvals">
              {stages.length === 0 ? <Empty>No approvers are set.</Empty> : (
                <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {stages.map((rs, i) => {
                    const tracks = new Set(rs.map((r, k) => r.lane || `solo-${k}`)).size;
                    const quorum = rs.find((r) => r.quorum)?.quorum ?? null;
                    return (
                      <li key={i} style={{ padding: "12px 16px", borderTop: "1px solid #F2F4F7" }}>
                        <div className="flex items-baseline" style={{ gap: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 500, color: "#6B6B76" }}>Stage {i + 1}</span>
                          {rs.find((r) => r.stage_label)?.stage_label && <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{rs.find((r) => r.stage_label)!.stage_label}</span>}
                          {tracks > 1 && <span style={{ fontSize: 12, color: "#9A9AA3" }}>{quorum ? `${quorum} of ${tracks} tracks must clear` : `all ${tracks} tracks in parallel`}</span>}
                        </div>
                        <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                          {rs.map((r, k) => {
                            const extra = [
                              r.lane ? `track ${r.lane}` : null,
                              r.deadline_days ? `${r.deadline_days} ${r.deadline_days === 1 ? "day" : "days"} to decide` : null,
                              r.require_signature ? "signs" : null,
                              cond(r.condition),
                              r.is_auto_added ? "added automatically" : null,
                            ].filter(Boolean);
                            return (
                              <li key={k} style={{ fontSize: 13.5, color: "#0F0F12" }}>
                                {who(r.label, r.approver_user_id)}
                                {extra.length > 0 && <span style={{ fontSize: 12, color: "#6B6B76" }}> · {extra.join(" · ")}</span>}
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    );
                  })}
                </ol>
              )}
              {data.slabs.length > 0 && (
                <div style={{ padding: "12px 16px", borderTop: "1px solid #F2F4F7" }}>
                  <div style={{ fontSize: 12, fontWeight: 500, color: "#6B6B76", marginBottom: 4 }}>Amount bands</div>
                  {data.slabs.map((s, i) => (
                    <div key={i} style={{ fontSize: 13.5, color: "#0F0F12" }}>
                      {s.min_amount === 0 ? "Any amount" : `${Number(s.min_amount).toLocaleString("en-IN")} and above`}
                      <span style={{ color: "#6B6B76" }}> → {person(s.approver_user_id)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Notifications" count={data.notify.length} countLabel={data.notify.length === 1 ? "person" : "people"} edit={{ to: "/builder/notifications", templateId }} testId="review-notifications">
              {data.notify.length === 0 ? <Empty>Nobody is told.</Empty> : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {data.notify.map((n, i) => {
                    const label = n.is_auto_added && n.label?.startsWith("Band:") ? `${person(n.notifyee_user_id)} (${n.label})` : who(n.label === "Manually added" ? null : n.label, n.notifyee_user_id);
                    const when = n.is_auto_added ? "every step" : (n.events ?? ["raised"]).map((e) => EVENT_LABEL[e] ?? e).join(", ");
                    const c = cond(n.condition);
                    return (
                      <li key={i} className="flex items-baseline" style={{ gap: 10, padding: "9px 16px", borderTop: "1px solid #F2F4F7" }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, color: "#0F0F12" }}>{label}</span>
                        <span style={{ fontSize: 12, color: "#6B6B76", textAlign: "right" }}>{when}{c ? ` · ${c}` : ""}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        )}
      </div>
    </BuilderChrome>
  );
}

function Card({ title, count, countLabel, edit, testId, children }: {
  title: string; count?: number; countLabel?: string; testId: string;
  edit: { to: "/builder" | "/builder/approvers" | "/builder/notifications"; templateId: string }; children: ReactNode;
}) {
  return (
    <section data-testid={testId} className="bg-white" style={{ border: "1px solid #EAEAEC", borderRadius: 14, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" }}>
      <div className="flex items-center" style={{ gap: 8, padding: "12px 16px" }}>
        <span style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{title}</span>
        {count !== undefined && <span style={{ fontSize: 12.5, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{count}{countLabel ? ` ${countLabel}` : ""}</span>}
        <Link to={edit.to} search={{ templateId: edit.templateId }} style={{ marginLeft: "auto", fontSize: 12.5, color: "#3F3F46", textDecoration: "none" }} className="hover:underline">
          Edit
        </Link>
      </div>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl style={{ margin: 0 }}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex" style={{ gap: 12, padding: "9px 16px", borderTop: "1px solid #F2F4F7" }}>
          <dt style={{ flex: "0 0 150px", fontSize: 12.5, color: "#6B6B76" }}>{k}</dt>
          <dd style={{ margin: 0, flex: 1, minWidth: 0, fontSize: 13.5, color: "#0F0F12", overflowWrap: "anywhere" }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div style={{ padding: "12px 16px", borderTop: "1px solid #F2F4F7", fontSize: 13, color: "#9A9AA3" }}>{children}</div>;
}
