import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { setCrumbLabel } from "@/lib/crumb";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, FileText, Link2, Loader2, Share2, Sparkles, User, Users } from "lucide-react";
import { PRIMARY } from "@/components/admin/kit";
import { db } from "@/lib/db";
import { validateField } from "@/lib/validateField";
import { evaluateFormula } from "@/lib/formula";
import { toast } from "sonner";
import { FieldRenderer } from "@/components/builder/FieldRenderer";
import { WordImport } from "@/components/WordImport";
import { CampaignMatchBanner, campaignProblem, useCampaignMatch } from "@/components/campaigns/CampaignMatch";
import type { FieldKind, PlacedField } from "@/components/builder/types";
import { DEFAULT_LABELS, isEmbedded, isLayout, isPermission } from "@/components/builder/palette";
import { type ApprovalSlab } from "@/lib/approvalSlabs";
import { resolveWatcher } from "@/lib/routing";
import { addWorkingDays, loadOrgHolidays } from "@/lib/workdays";
import { uploadAttachment } from "@/lib/attachment-fn";
import { deleteDraft, setCc } from "@/lib/chain";
import { fmtDate } from "@/lib/dates";

export const Route = createFileRoute("/forms/$formId")({
  // Resuming a draft is the same screen with something already in it.
  validateSearch: (search: Record<string, unknown>): { draft?: string } => ({
    draft: typeof search.draft === "string" ? search.draft : undefined,
  }),
  head: () => ({ meta: [{ title: "Fill Form · Admin Services Portal" }] }),
  component: FillFormPage,
});

type EmployeeRow = {
  employee_id: string;
  name: string;
  designation: string | null;
  department: string | null;
  gate_pass_card_number: string | null;
};

type ApproverRule = {
  approver_user_id: string | null;
  deadline_days: number | null;
  label: string | null;
  is_auto_added: boolean | null;
  employee?: { name: string; designation: string | null };
};

type NotifRule = {
  notifyee_user_id: string | null;
  label: string | null;
  is_auto_added: boolean | null;
  employee?: { name: string; designation: string | null };
};

// One step of the plan preview_approval_chain returns.
type PlanStep = {
  step_index: number;
  lane: number;
  lane_step: number;
  approver: string;
  days: number;
  quorum: number | null;
  stage_label: string | null;
  lane_label: string | null;
};

// One card of the form: the answers under one of its section headings.
type FormSection = {
  title: string;
  icon: typeof FileText;
  fields: PlacedField[];
};

function FillFormPage() {
  // Whoever the viewer is acting as. This was a constant that named one
  // person and carried somebody else's id, so the screen said one name
  // and the submission recorded another.
  const { currentUser } = useCurrentUser();
  const { formId } = Route.useParams();
  const navigate = useNavigate();

  const [formName, setFormName] = useState("Form");
  useEffect(() => {
    const path = `/forms/${formId}`;
    if (formName !== "Form") setCrumbLabel(path, formName);
    return () => setCrumbLabel(path, null);
  }, [formId, formName]);
  const [fields, setFields] = useState<PlacedField[]>([]);
  const [loading, setLoading] = useState(true);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const { draft: draftId } = Route.useSearch();
  // The submission being edited. Set from ?draft= on arrival, or the
  // moment a draft is first saved, so saving twice updates one row
  // rather than leaving a trail of abandoned ones.
  const [openDraft, setOpenDraft] = useState<string | null>(draftId ?? null);
  // A draft started for this person when an earlier request was approved
  // (an MNO ticket's NFA, say): say where it came from, and that it is
  // already saved — it was made by the database with the approval, so a
  // closed tab or a crash loses nothing; it waits in My Submissions.
  const [draftOrigin, setDraftOrigin] = useState<{ ref: string | null; id: string } | null>(null);
  useEffect(() => {
    if (!openDraft) { setDraftOrigin(null); return; }
    let live = true;
    void (async () => {
      const { data: d } = await db.from("form_submissions").select("parent_submission_id").eq("id", openDraft).maybeSingle();
      const parentId = (d as { parent_submission_id: string | null } | null)?.parent_submission_id;
      if (!parentId) { if (live) setDraftOrigin(null); return; }
      const { data: p } = await db.from("form_submissions").select("ref_number").eq("id", parentId).maybeSingle();
      if (live) setDraftOrigin({ id: parentId, ref: (p as { ref_number: string | null } | null)?.ref_number ?? null });
    })();
    return () => { live = false; };
  }, [openDraft]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const discardDraft = async () => {
    if (!openDraft) return;
    const { error } = await deleteDraft(openDraft, currentUser.employee_id);
    if (error) { toast.error(error.message); return; }
    toast.success("Draft deleted");
    navigate({ to: "/submissions" });
  };
  // How urgent it is, and who it is copied to — set on the review step.
  const [priority, setPriority] = useState<"normal" | "high" | "urgent">("normal");
  const [cc, setCcList] = useState<string[]>([]);
  const [people, setPeople] = useState<{ employee_id: string; name: string; designation: string | null }[]>([]);
  // Deadlines in the preview are counted on the working calendar, as the
  // database will count them; re-render once it has loaded.
  const [, setCalendarReady] = useState(false);
  useEffect(() => { void loadOrgHolidays().then(() => setCalendarReady(true)); }, []);

  useEffect(() => {
    void db.from("employees").select("employee_id, name, designation").order("name")
      .then(({ data }) => setPeople((data ?? []) as typeof people));
  }, []);
  // A draft brings its own priority and CC list with it.
  useEffect(() => {
    if (!openDraft) return;
    void (async () => {
      const [{ data: sub }, { data: ccs }] = await Promise.all([
        db.from("form_submissions").select("priority").eq("id", openDraft).maybeSingle(),
        db.from("submission_cc").select("employee_id").eq("submission_id", openDraft),
      ]);
      const pr = (sub as { priority?: string } | null)?.priority;
      if (pr === "high" || pr === "urgent" || pr === "normal") setPriority(pr);
      setCcList((ccs ?? []).map((c) => c.employee_id as string));
    })();
    // Only the draft that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [savingDraft, setSavingDraft] = useState(false);
  const [employeeData, setEmployeeData] = useState<EmployeeRow | null>(null);
  const [approvalRules, setApprovalRules] = useState<ApproverRule[]>([]);
  const [notifRules, setNotifRules] = useState<NotifRule[]>([]);
  const [slabs, setSlabs] = useState<ApprovalSlab[]>([]);
  const [empMap, setEmpMap] = useState<Record<string, { name: string; designation: string | null }>>({});
  // Who the request will actually go to depends on who is raising it:
  // "line manager" is their own, and the form's creator may be watching.
  const [lineManager, setLineManager] = useState<string | null>(null);
  const [formCreator, setFormCreator] = useState<string | null>(null);
  // What approving it does: "campaign_extension" changes the campaign it names.
  const [onApproval, setOnApproval] = useState<string | null>(null);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setLoading(true);
      const [{ data: tpl }, { data: rows }, { data: aRules }, { data: nRules }, { data: slabRows }] =
        await Promise.all([
          db.from("form_templates").select("name, created_by, on_approval").eq("id", formId).maybeSingle(),
          db.from("form_fields").select("*").eq("form_template_id", formId).order("order_index"),
          // In chain order — the engine walks rules by step_index.
          db.from("approval_rules").select("*").eq("form_template_id", formId).order("step_index"),
          db.from("notification_rules").select("*").eq("form_template_id", formId),
          db.from("approval_slabs").select("*").eq("form_template_id", formId).order("order_index"),
        ]);
      if (cancel) return;

      if (tpl?.name) setFormName(tpl.name);
      setFormCreator((tpl as { created_by?: string | null } | null)?.created_by ?? null);
      setOnApproval((tpl as { on_approval?: string | null } | null)?.on_approval ?? null);
      setSlabs((slabRows ?? []) as ApprovalSlab[]);

      const placed: PlacedField[] = (rows ?? []).map((row) => {
        const cfg = (row.field_config as { helper?: string; options?: string[]; placeholder?: string; formula?: string; team?: string; ccTeam?: boolean; allowOther?: boolean; prefill?: string } | null) ?? {};
        const kind = (row.field_type ?? "text") as FieldKind;
        return {
          id: row.id,
          kind,
          label: row.field_name ?? DEFAULT_LABELS[kind] ?? "Field",
          required: row.is_required ?? false,
          helper: cfg.helper ?? "",
          options: cfg.options,
          placeholder: cfg.placeholder,
          formula: cfg.formula,
          subject: (cfg as { subject?: boolean }).subject === true,
          team: cfg.team,
          ccTeam: cfg.ccTeam,
          allowOther: cfg.allowOther,
          prefill: cfg.prefill,
          // The builder's min, max, lengths and pattern. Never read here,
          // so "Units at most 10" let 12 through.
          validation: (cfg as { validation?: PlacedField["validation"] }).validation,
          order_index: row.order_index ?? 0,
        };
      });
      setFields(placed);
      // Fields that start filled (Finance's standing NFA notes): a draft's
      // own answers, loaded separately, take precedence.
      const prefilled = placed.filter((f) => f.prefill);
      if (prefilled.length) setValues((prev) => ({ ...Object.fromEntries(prefilled.map((f) => [f.id, f.prefill])), ...prev }));

      // Enrich rules with employee names (including possible slab approvers)
      const approverIds = (aRules ?? []).map((r) => r.approver_user_id).filter(Boolean) as string[];
      const notifIds = (nRules ?? []).map((r) => r.notifyee_user_id).filter(Boolean) as string[];
      const slabIds = (slabRows ?? []).map((s) => s.approver_user_id).filter(Boolean) as string[];
      const creatorId = (tpl as { created_by?: string | null } | null)?.created_by ?? null;
      const allIds = Array.from(new Set([...approverIds, ...notifIds, ...slabIds, ...(creatorId ? [creatorId] : [])]));
      let empMap: Record<string, { name: string; designation: string | null }> = {};
      if (allIds.length > 0) {
        const { data: emps } = await db
          .from("employees")
          .select("employee_id, name, designation")
          .in("employee_id", allIds);
        (emps ?? []).forEach((e) => { empMap[e.employee_id] = { name: e.name, designation: e.designation }; });
      }
      setEmpMap(empMap);

      setApprovalRules((aRules ?? []).map((r) => ({ ...r, employee: r.approver_user_id ? empMap[r.approver_user_id] : undefined })));
      setNotifRules((nRules ?? []).map((r) => ({ ...r, employee: r.notifyee_user_id ? empMap[r.notifyee_user_id] : undefined })));
      setLoading(false);
    })();
    return () => { cancel = true; };
  }, [formId]);

  // The form as one page of cards, as the design lays it out: who it is
  // for, any linked forms, then the form's own sections, each card titled
  // by the section heading the builder put there.
  const sections: FormSection[] = useMemo(() => {
    const out: FormSection[] = [];
    const employeeFields = fields.filter((f) => f.kind === "employee" || f.kind.startsWith("gen_"));
    if (employeeFields.length > 0) out.push({ title: "Employee details", icon: Users, fields: employeeFields });
    const linkedFields = fields.filter((f) => isEmbedded(f.kind));
    if (linkedFields.length > 0) out.push({ title: "Linked forms", icon: Link2, fields: linkedFields });
    let current: FormSection | null = null;
    for (const f of fields) {
      if (isPermission(f.kind) || f.kind.startsWith("gen_") || isEmbedded(f.kind) || f.kind === "employee") continue;
      if (isLayout(f.kind)) { current = { title: f.label, icon: FileText, fields: [] }; out.push(current); continue; }
      if (!current) { current = { title: "Details", icon: FileText, fields: [] }; out.push(current); }
      current.fields.push(f);
    }
    return out.filter((sec) => sec.fields.length > 0);
  }, [fields]);

  // The person filling the form in, so the fields marked "auto-filled"
  // have something to fill from.
  //
  // employeeData was only ever set by an employee-picker field, and no
  // seeded form has one — so every gen_ field resolved to an empty
  // string, and because they are required, handleNext refused to move
  // on. Four of the five forms could not be submitted at all, and the
  // field the person was told to fill had no input to fill it with.
  useEffect(() => {
    if (!currentUser.employee_id) return;
    let cancelled = false;
    (async () => {
      const { data } = await db
        .from("employees")
        .select("employee_id, name, designation, department, gate_pass_card_number")
        .eq("employee_id", currentUser.employee_id)
        .maybeSingle();
      // A picker marked as the request's subject still wins (see setValue).
      if (!cancelled && data) setEmployeeData((prev) => prev ?? (data as EmployeeRow));
    })();
    return () => { cancelled = true; };
  }, [currentUser.employee_id]);

  // The requester's own line manager, and their name for the preview.
  useEffect(() => {
    if (!currentUser.employee_id) return;
    let cancelled = false;
    (async () => {
      const { data: me } = await db
        .from("employees")
        .select("line_manager_id")
        .eq("employee_id", currentUser.employee_id)
        .maybeSingle();
      const managerId = (me as { line_manager_id?: string | null } | null)?.line_manager_id ?? null;
      if (cancelled) return;
      setLineManager(managerId);
      if (managerId) {
        const { data: mgr } = await db
          .from("employees")
          .select("employee_id, name, designation")
          .eq("employee_id", managerId)
          .maybeSingle();
        if (!cancelled && mgr) {
          setEmpMap((prev) => ({ ...prev, [mgr.employee_id]: { name: mgr.name, designation: mgr.designation } }));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser.employee_id]);

  // Whether a blank required question blocks the request here.
  const [enforceRequired, setEnforceRequired] = useState(true);
  useEffect(() => {
    let live = true;
    void db.rpc("required_fields_enforced", {}).then(({ data, error }) => {
      if (live && !error && data === false) setEnforceRequired(false);
    });
    return () => { live = false; };
  }, []);

  // Who will be asked, from the planner the chain is built from, given
  // the answers on screen — worked out again as they change (an amount can
  // add a step), a moment after the typing stops.
  const [plan, setPlan] = useState<PlanStep[] | null>(null);
  const previewKey = loading ? "" : JSON.stringify(answerRows("preview").map((r) => [r.field_name, r.value]));
  useEffect(() => {
    if (loading || !currentUser.employee_id) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const answers: Record<string, string> = {};
      for (const r of answerRows("preview")) if (r.field_name) answers[r.field_name] = r.value;
      const { data, error } = await db.rpc("preview_approval_chain", {
        p_form_template_id: formId,
        p_requester: currentUser.employee_id,
        p_answers: answers,
      });
      if (cancelled) return;
      if (error) { setPlan([]); return; }
      const steps = (data ?? []) as PlanStep[];
      // Roles resolve to people this screen may not have named yet.
      const missing = Array.from(new Set(steps.map((x) => x.approver))).filter((id) => !empMap[id]);
      if (missing.length) {
        const { data: emps } = await db.from("employees").select("employee_id, name, designation").in("employee_id", missing);
        if (cancelled) return;
        setEmpMap((prev) => {
          const next = { ...prev };
          (emps ?? []).forEach((e) => { next[e.employee_id] = { name: e.name, designation: e.designation }; });
          return next;
        });
      }
      setPlan(steps);
    }, plan === null ? 0 : 600);
    return () => { cancelled = true; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, currentUser.employee_id, formId, loading]);

  function setValue(id: string, v: unknown) {
    setValues((prev) => ({ ...prev, [id]: v }));
    const field = fields.find((f) => f.id === id);
    // The auto-filled fields describe the requester. A person picker drives
    // them only when the form says the request is about that person
    // (field_config.subject); otherwise it is just another answer — SIM
    // Transfer's "Transfer to" was overwriting the requester's name.
    if (field?.kind === "employee" && (field as { subject?: boolean }).subject && v && typeof v === "object") {
      setEmployeeData(v as EmployeeRow);
    }
  }

  function genValue(kind: FieldKind): string {
    if (!employeeData) return "";
    if (kind === "gen_employee_name") return employeeData.name;
    if (kind === "gen_designation") return employeeData.designation ?? "";
    if (kind === "gen_gate_pass") return employeeData.gate_pass_card_number ?? "";
    return "";
  }

  // What is wrong with this field, or null. This used to answer only
  // "is it empty", so every min, max, length and pattern the builder
  // collected went unenforced — and a date range passed with one end
  // filled, because it asked whether *every* half was empty.
  function problemWith(field: PlacedField): string | null {
    if (isPermission(field.kind) || field.kind === "calculation") return null;
    // An organisation may let a request go in with required questions
    // blank (tenants.enforce_required): the star stays, the block goes;
    // what is answered is still checked.
    const required = field.required && enforceRequired;
    if (field.kind.startsWith("gen_")) {
      return required && !genValue(field.kind) ? `${field.label} is required` : null;
    }
    return validateField({ ...field, required }, values[field.id]);
  }

  // Values are stored against the field's label rather than its id,
  // because that is what a submission is read back as. Coming the other
  // way means matching on the label, which is why two fields sharing one
  // label would collide — the builder should not allow that, and this is
  // where it would show.
  useEffect(() => {
    if (!openDraft || fields.length === 0) return;
    let cancelled = false;
    (async () => {
      const { data } = await db
        .from("submission_values")
        .select("field_name, value")
        .eq("submission_id", openDraft);
      if (cancelled || !data?.length) return;

      const byLabel: Record<string, string> = {};
      data.forEach((row) => { byLabel[row.field_name] = row.value; });

      setValues((prev) => {
        const next = { ...prev };
        for (const f of fields) {
          const saved = byLabel[f.label];
          if (saved === undefined) continue;
          // A compound answer (a date range, a list) was saved as JSON; it
          // comes back as what the field holds, not as its text.
          let restored: unknown = saved;
          if (f.kind === "checkbox") restored = saved === "Yes";
          else if (/^\s*[[{]/.test(saved)) { try { restored = JSON.parse(saved); } catch { /* text after all */ } }
          next[f.id] = restored;
        }
        return next;
      });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDraft, fields.length]);

  /** Every answer, in the shape submission_values wants. */
  function answerRows(submissionId: string) {
    return fields
      .filter((f) => !isPermission(f.kind))
      .map((f) => {
        const str = f.kind.startsWith("gen_") ? genValue(f.kind) : (() => {
          if (f.kind === "calculation" && f.formula) {
            const result = evaluateFormula(f.formula, fields, values, f.id);
            return result !== null ? String(result) : "";
          }
          const v = values[f.id];
          if (v === undefined || v === null) return "";
          if (typeof v === "string") return v;
          if (typeof v === "boolean") return v ? "Yes" : "No";
          if (typeof v === "number") return String(v);
          // The answer records which file; the bytes go to attachments.
          if (v instanceof File) return v.name;
          return JSON.stringify(v);
        })();
        return { submission_id: submissionId, field_name: f.label, value: str };
      });
  }

  /**
   * Keep what has been entered without asking anybody to approve it.
   *
   * A draft deliberately gets no approval chain — that is the whole
   * difference between saving and submitting, and it is why nobody is
   * notified. Values are replaced rather than merged, so the draft is
   * always exactly what is on screen.
   */
  /**
   * Send every newly chosen file to the submission. Returns an error
   * message, or null when there was nothing to send or it all arrived.
   *
   * A file already attached to a resumed draft is held as its name, not
   * as a File, so it is not sent again.
   */
  async function uploadPendingFiles(submissionId: string): Promise<string | null> {
    for (const f of fields) {
      const v = values[f.id];
      if (f.kind !== "file" || !(v instanceof File)) continue;
      const body = new FormData();
      body.set("submissionId", submissionId);
      body.set("fieldName", f.label);
      body.set("uploadedBy", currentUser.employee_id);
      body.set("file", v);
      const result = await uploadAttachment({ data: body }).catch((e: unknown) => ({
        ok: false as const,
        error: e instanceof Error ? e.message : "the upload failed",
      }));
      if (!result.ok) return `${f.label}: ${result.error}`;
      setValues((prev) => ({ ...prev, [f.id]: v.name }));
    }
    return null;
  }

  async function handleSaveDraft() {
    setSavingDraft(true);
    try {
      let id = openDraft;

      if (!id) {
        const { data, error } = await db
          .from("form_submissions")
          .insert({ form_template_id: formId, submitted_by: currentUser.employee_id, status: "draft", priority })
          .select("id")
          .single();
        if (error || !data) { toast.error("Could not save the draft: " + (error?.message ?? "unknown")); return; }
        id = data.id as string;
        setOpenDraft(id);
      }

      await db.from("form_submissions").update({ priority }).eq("id", id);
      await setCc(id, cc, currentUser.employee_id);
      await db.from("submission_values").delete().eq("submission_id", id);
      const rows = answerRows(id).filter((r) => r.value !== "");
      if (rows.length) await db.from("submission_values").insert(rows);

      const uploadErr = await uploadPendingFiles(id);
      if (uploadErr) {
        toast.error("Draft saved, but a file did not attach — " + uploadErr);
        return;
      }

      toast.success("Draft saved — it is in My Submissions");
    } finally {
      setSavingDraft(false);
    }
  }

  // A Campaign Extension request: which campaign its "Campaign" answer names.
  const isExtension = onApproval === "campaign_extension";
  const campaignField = fields.find((f) => f.label === "Campaign");
  const campaignText = isExtension && campaignField ? String(values[campaignField.id] ?? "") : "";
  const campaignMatch = useCampaignMatch(campaignText);
  // What the campaign already has fills the answers left blank.
  useEffect(() => {
    if (!campaignMatch) return;
    const fill: Record<string, unknown> = {};
    for (const [label, v] of [["Current end date", campaignMatch.ends_on], ["Modality", campaignMatch.modality]] as const) {
      const f = fields.find((x) => x.label === label);
      if (f && v && !values[f.id]) fill[f.id] = v;
    }
    if (Object.keys(fill).length) setValues((cur) => ({ ...cur, ...fill }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignMatch]);

  async function handleSubmit() {
    // Every field, not the current step's. handleNext only ever checked
    // the step being left, so the last step was never checked at all —
    // and a single-step form was never checked once.
    const firstBad = fields.find((fl) => problemWith(fl) !== null);
    if (firstBad) {
      // Bring the card that needs attention into view, rather than naming
      // a field the submitter has to go and find.
      const at = sections.findIndex((sec) => sec.fields.some((fl) => fl.id === firstBad.id));
      if (at >= 0) document.getElementById(`form-section-${at}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      toast.error(problemWith(firstBad)!);
      return;
    }
    // A campaign extension changes the campaign it names: one that exists,
    // is running, and has none waiting already.
    if (isExtension) {
      const problem = campaignProblem(campaignText, campaignMatch);
      if (problem) { toast.error(problem); return; }
    }

    setSubmitting(true);
    try {
      // A draft becomes the submission rather than spawning a second
      // one, so resuming and submitting leaves one row with one history.
      let sub: { id: string } | null = null;

      if (openDraft) {
        const { error } = await db
          .from("form_submissions")
          .update({ status: "submitted", submitted_at: new Date().toISOString(), priority })
          .eq("id", openDraft);
        if (error) { toast.error("Failed to submit: " + error.message); return; }
        await db.from("submission_values").delete().eq("submission_id", openDraft);
        sub = { id: openDraft };
      } else {
        const { data, error } = await db
          .from("form_submissions")
          .insert({ form_template_id: formId, submitted_by: currentUser.employee_id, status: "submitted", priority })
          .select("id")
          .single();
        if (error || !data) { toast.error("Failed to submit: " + (error?.message ?? "unknown")); return; }
        sub = { id: data.id as string };
      }

      const valueRows = fields
        .filter((f) => !isPermission(f.kind))
        .map((f) => {
          let str = f.kind.startsWith("gen_") ? genValue(f.kind) : (() => {
            if (f.kind === "calculation" && f.formula) {
              const result = evaluateFormula(f.formula, fields, values, f.id);
              return result !== null ? String(result) : "";
            }
            const v = values[f.id];
            if (v === undefined || v === null) return "";
            if (typeof v === "string") return v;
            if (typeof v === "boolean") return v ? "Yes" : "No";
            if (typeof v === "number") return String(v);
            // The answer records which file; the bytes go to attachments.
            if (v instanceof File) return v.name;
            return JSON.stringify(v);
          })();
          return { submission_id: sub.id, field_name: f.label, value: str };
        });
      if (valueRows.length > 0) {
        // The chain reads the amount from these rows, so a failed write
        // here would route a 620,000 claim as nothing at all. Stop
        // rather than build a chain on answers that are not there.
        const { error: valuesErr } = await db.from("submission_values").insert(valueRows);
        if (valuesErr) {
          // Back to a draft, so it is in My Submissions to submit again
          // rather than "submitted" with nobody asked.
          await db.from("form_submissions").update({ status: "draft" }).eq("id", sub.id);
          setOpenDraft(sub.id);
          toast.error("Your answers could not be saved, so it was kept as a draft: " + valuesErr.message);
          return;
        }
      }

      // Files before the chain: once it exists, the evidence it was
      // routed on is fixed and cannot be attached any more.
      const uploadErr = await uploadPendingFiles(sub.id);
      if (uploadErr) {
        await db.from("form_submissions").update({ status: "draft" }).eq("id", sub.id);
        setOpenDraft(sub.id);
        toast.error("A file did not attach, so it was kept as a draft — " + uploadErr);
        return;
      }

      // Who is copied, before the chain: building it tells them.
      const { error: ccErr } = await setCc(sub.id, cc, currentUser.employee_id);
      if (ccErr) {
        await db.from("form_submissions").update({ status: "draft" }).eq("id", sub.id);
        setOpenDraft(sub.id);
        toast.error("The CC list could not be saved, so it was kept as a draft — " + ccErr.message);
        return;
      }

      // How far a claim climbs depends on the amount, and the database
      // reads that from the answers just written rather than taking it
      // from here. Which approvers that means, in what order, and which
      // of them is live is decided there too — it is several rows that
      // have to agree, and it must not be a client's opinion.
      const { error: chainErr } = await db.rpc("build_approval_chain", {
        p_subject_type: "form_submission",
        p_subject_id: sub.id,
        p_form_template_id: formId,
      });
      if (chainErr) {
        // The submission exists; only its routing failed. Saying
        // "submitted" and nothing else would leave it invisible.
        toast.error("Submitted, but approvals were not set up: " + chainErr.message);
      }

      toast.success("Submitted successfully!");
      navigate({ to: "/status/$submissionId", params: { submissionId: sub.id } });
    } finally {
      setSubmitting(false); }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex items-center gap-2 text-sm" style={{ color: "#6B6B76" }}>
          <Loader2 size={14} className="animate-spin" /> Loading form…
        </div>
      </div>
    );
  }

  if (sections.length === 0) {
    return <div className="flex items-center justify-center min-h-screen text-sm" style={{ color: "#6B6B76" }}>This form has no fields.</div>;
  }

  const cardStyle: React.CSSProperties = { border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" };
  const cardHead = (title: React.ReactNode, Icon: typeof FileText, aside?: React.ReactNode) => (
    <div className="flex items-center" style={{ gap: 12, padding: "12px 20px", borderBottom: "1px solid #EEF0F4" }}>
      <span style={{ width: 30, height: 30, borderRadius: 8, background: "#F3F5F8", border: "1px solid #ECEEF2", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <Icon size={14} strokeWidth={1.6} />
      </span>
      <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>{title}</h2>
      {aside && <span style={{ marginLeft: "auto" }}>{aside}</span>}
    </div>
  );
  const grid: React.CSSProperties = { padding: "18px 20px 20px", display: "grid", gap: "16px 18px" };
  const control: React.CSSProperties = { height: 38, boxSizing: "border-box", width: "100%", padding: "0 12px", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13.5, color: "#0F0F12" };
  const btn: React.CSSProperties = { height: 40, borderRadius: 10, fontSize: 14, padding: "0 16px", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" };

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1180, padding: "14px 28px 48px", gap: 16 }}>
      <Link to="/forms" className="inline-flex items-center hover:underline" style={{ gap: 6, alignSelf: "flex-start", fontSize: 13, color: "#6B6B76", padding: "4px 2px" }}>
        <ChevronLeft size={14} strokeWidth={1.6} /> Available Forms
      </Link>

      {/* What it is, who is raising it, and the two ways out — kept in view. */}
      <div className="flex flex-wrap items-center justify-between" data-testid="form-head"
        style={{ gap: 12, position: "sticky", top: 0, zIndex: 5, margin: "-8px -4px 0", padding: "10px 4px", background: "#F2F4F7" }}>
        <div className="flex items-center" style={{ gap: 14 }}>
          <span style={{ width: 42, height: 42, borderRadius: 11, background: "#FFFFFF", border: "1px solid #EAEAEC", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <FileText size={17} strokeWidth={1.5} />
          </span>
          <div className="flex flex-col" style={{ gap: 3 }}>
            <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12" }}>{formName}</h1>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Submitting as <span style={{ color: "#0F0F12" }}>{currentUser.name}</span></span>
          </div>
        </div>
        <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
          {openDraft && (confirmDiscard ? (
            <span className="inline-flex items-center gap-1.5" style={{ fontSize: 12.5 }}>
              <span style={{ color: "#3F3F46" }}>Delete this draft?</span>
              <button onClick={discardDraft} style={{ ...btn, height: 32, fontSize: 12.5, padding: "0 12px", border: 0, background: "#B4372D", color: "#fff" }}>Delete</button>
              <button onClick={() => setConfirmDiscard(false)} style={{ ...btn, height: 32, fontSize: 12.5, padding: "0 12px", border: "1px solid #EAEAEC", background: "#fff", color: "#3F3F46" }}>Keep</button>
            </span>
          ) : (
            <button onClick={() => setConfirmDiscard(true)} style={{ ...btn, border: "1px solid transparent", background: "transparent", color: "#B4372D" }}>
              Delete draft
            </button>
          ))}
          <button onClick={handleSaveDraft} disabled={savingDraft || submitting}
            style={{ ...btn, border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#27272A", cursor: savingDraft ? "not-allowed" : "pointer" }}>
            {savingDraft ? "Saving…" : openDraft ? "Update draft" : "Save draft"}
          </button>
          <button onClick={handleSubmit} disabled={submitting}
            style={{ ...btn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500, padding: "0 20px", opacity: submitting ? 0.7 : 1, cursor: submitting ? "not-allowed" : "pointer" }}>
            {submitting && <Loader2 size={14} className="animate-spin" />}
            {submitting ? "Submitting…" : "Submit request"}
          </button>
        </div>
      </div>

      {draftOrigin && (
        <div data-testid="draft-origin" className="flex items-center gap-2 flex-wrap"
             style={{ padding: "12px 16px", borderRadius: 12, background: "#EEF4FB", border: "1px solid #D8E6F5", fontSize: 13.5, color: "#27272A" }}>
          <span>
            Started for you when{" "}
            <Link to="/status/$submissionId" params={{ submissionId: draftOrigin.id }} style={{ fontWeight: 500, color: "#27272A", textDecoration: "underline" }}>
              {draftOrigin.ref ?? "the earlier request"}
            </Link>{" "}
            was approved, with its details filled in. It is already saved as a draft: if you leave, it waits in My Submissions.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-start" style={{ gap: 16 }}>
        <div className="flex flex-col" style={{ flex: "999 1 560px", minWidth: 0, gap: 16 }}>
          {/* Importing a vetted Word NFA is for the campaign and NFA forms that come as one. */}
          {/NFA|Campaign/i.test(formName) && (
            <WordImport
              templateId={formId}
              formId={formId}
              showSample={/NFA/.test(formName)}
              onApply={(found) => setValues((v) => ({ ...v, ...Object.fromEntries(found.map((m) => [m.fieldId, m.value])) }))}
            />
          )}

          {isExtension && <CampaignMatchBanner text={campaignText} match={campaignMatch} />}

          {sections.map((sec, si) => (
            <section key={si} id={`form-section-${si}`} style={cardStyle} data-testid="form-section">
              {cardHead(sec.title, sec.icon)}
              <div className="grid-cols-1 md:grid-cols-2" style={grid}>
                {sec.fields.map((f) =>
                  f.kind.startsWith("gen_") ? (
                    <GenFieldDisplay key={f.id} field={f} value={genValue(f.kind)} />
                  ) : (
                    <FieldRenderer key={f.id} flat field={f} value={values[f.id]} onChange={(v) => setValue(f.id, v)} allFields={fields} allValues={values} />
                  ),
                )}
              </div>
            </section>
          ))}

          {/* How urgent it is, and who it is copied to. */}
          <section style={cardStyle} data-testid="form-sharing">
            {cardHead("Sharing", Share2)}
            <div className="grid-cols-1 md:grid-cols-2" style={grid}>
              <label className="flex flex-col" style={{ gap: 7 }}>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>Priority</span>
                <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} aria-label="Priority" style={control}>
                  <option value="normal">Normal</option>
                  <option value="high">High — a day less at each step</option>
                  <option value="urgent">Urgent — half the time at each step</option>
                </select>
              </label>
              <div className="flex flex-col" style={{ gap: 7, minWidth: 0 }}>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>
                  Copy people on it <span style={{ fontSize: 12, fontWeight: 400, color: "#9A9AA3", marginLeft: 6 }}>Optional</span>
                </span>
                <select
                  value=""
                  onChange={(e) => { const v = e.target.value; if (v) setCcList((l) => (l.includes(v) ? l : [...l, v])); }}
                  aria-label="Copy somebody"
                  style={control}
                >
                  <option value="">Add somebody…</option>
                  {people.filter((p) => p.employee_id !== currentUser.employee_id && !cc.includes(p.employee_id)).map((p) => (
                    <option key={p.employee_id} value={p.employee_id}>{p.name}{p.designation ? ` — ${p.designation}` : ""}</option>
                  ))}
                </select>
                {cc.length > 0 && (
                  <div className="flex flex-wrap" style={{ gap: 6 }}>
                    {cc.map((id) => (
                      <span key={id} className="inline-flex items-center" style={{ gap: 4, height: 26, padding: "0 4px 0 9px", borderRadius: 7, background: "#F3F5F8", border: "1px solid #ECEEF2", fontSize: 12.5, color: "#0F0F12" }}>
                        {people.find((p) => p.employee_id === id)?.name ?? id}
                        <button onClick={() => setCcList((l) => l.filter((x) => x !== id))} aria-label="Remove"
                          style={{ width: 20, height: 20, border: 0, background: "transparent", color: "#6B6B76", borderRadius: 5 }}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                <span style={{ fontSize: 12.5, color: "#6B6B76" }}>They are told when it is raised and when it is decided, and can open it and its documents.</span>
              </div>
            </div>
          </section>
        </div>

        <aside className="flex flex-col" style={{ flex: "1 1 300px", minWidth: 0, gap: 16, position: "sticky", top: 70 }}>
          <ApproversRail plan={plan} notifRules={notifRules} empMap={empMap} requester={currentUser.employee_id} lineManager={lineManager} formCreator={formCreator}
            gatePass={fields.some((f) => isEmbedded(f.kind)) ? employeeData?.gate_pass_card_number ?? null : null} />
        </aside>
      </div>
    </div>
  );
}

function GenFieldDisplay({ field, value }: { field: PlacedField; value: string }) {
  return (
    <div className="placed-field flex flex-col" style={{ gap: 7, minWidth: 0 }}>
      <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
        <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{field.label}</span>
        <span className="inline-flex items-center" style={{ gap: 4, height: 20, padding: "0 7px", borderRadius: 6, background: "#EEF4FB", color: "#3F3F46", fontSize: 11.5 }}>
          <Sparkles size={11} /> Auto-filled
        </span>
      </div>
      <div style={{ minHeight: 38, boxSizing: "border-box", padding: "9px 12px", borderRadius: 9, background: "#F7F8FA", border: "1px solid #EAEAEC", fontSize: 13.5, color: value ? "#0F0F12" : "#9A9AA3", fontStyle: value ? "normal" : "italic" }}>
        {value || "Will auto-populate from Employee ID"}
      </div>
    </div>
  );
}

/**
 * Who will approve it, worked out from the answers on screen by the same
 * planner the chain is built from — so what it shows is what submitting
 * will do. Recomputed as the answers change (an amount can add a step).
 */
function ApproversRail({ plan, notifRules, empMap, requester, lineManager, formCreator, gatePass }: {
  plan: PlanStep[] | null;
  notifRules: NotifRule[];
  empMap: Record<string, { name: string; designation: string | null }>;
  requester: string | null;
  lineManager: string | null;
  formCreator: string | null;
  gatePass: string | null;
}) {
  // The plan, phase by phase. A phase with one track is a sequence; one
  // with several runs them at the same time.
  const phases: { idx: number; rows: PlanStep[]; lanes: number; quorum: number | null; label: string | null }[] = [];
  for (const st of plan ?? []) {
    let ph = phases.find((p) => p.idx === st.step_index);
    if (!ph) { ph = { idx: st.step_index, rows: [], lanes: 0, quorum: null, label: null }; phases.push(ph); }
    ph.rows.push(st);
    ph.quorum = ph.quorum ?? st.quorum;
    ph.label = ph.label ?? st.stage_label;
  }
  phases.forEach((ph) => { ph.lanes = new Set(ph.rows.map((r) => r.lane)).size; });

  // Watchers as the engine resolves them: roles become people, the first
  // approvers are told by their own notification instead, and nobody twice.
  const firstApprovers = new Set((plan ?? []).filter((x) => x.step_index === 0 && x.lane_step === 0).map((x) => x.approver));
  const seen = new Set<string>();
  const notified = notifRules.flatMap((r) => {
    const who = resolveWatcher(r, { requester, lineManager, formCreator });
    if (!who || firstApprovers.has(who) || seen.has(who)) return [];
    seen.add(who);
    return [{ id: who, name: empMap[who]?.name ?? who }];
  });

  const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  // Working days, as the database will count them when the step opens.
  const due = (days: number | null) => fmtDate(addWorkingDays(new Date(), days ?? 7)).slice(0, 5);
  const card: React.CSSProperties = { border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" };

  return (
    <>
      <section style={card} data-testid="who-will-approve">
        <div style={{ padding: "14px 18px", borderBottom: "1px solid #EEF0F4" }}>
          <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Who will approve</h2>
        </div>
        <div style={{ padding: "16px 18px 14px" }}>
          {plan === null ? (
            <div style={{ fontSize: 13, color: "#9A9AA3" }}>Working out who will be asked…</div>
          ) : phases.length === 0 ? (
            <div style={{ fontSize: 13, color: "#9A9AA3" }}>Nobody — this form has no approvers set up.</div>
          ) : phases.map((ph, pi) => {
            const last = pi === phases.length - 1;
            const laneSizes: Record<number, number> = {};
            ph.rows.forEach((r) => { laneSizes[r.lane] = (laneSizes[r.lane] ?? 0) + 1; });
            const together = ph.lanes > 1;
            const title = together
              ? ph.label ?? "Together"
              : ph.label ?? ph.rows[0]?.stage_label ?? empMap[ph.rows[0]?.approver]?.designation ?? "Approval";
            // Several tracks at once: how many of them must clear.
            const clears = together ? (ph.quorum ? `${ph.quorum} of ${ph.lanes}` : `all ${ph.lanes}`) : null;
            return (
              <div key={pi} style={{ position: "relative", paddingLeft: 32, paddingBottom: last ? 0 : 14 }}>
                {!last && <span style={{ position: "absolute", left: 10, top: 26, bottom: -2, width: 1.5, background: "#EAEAEC" }} />}
                <span style={{ position: "absolute", left: 0, top: 2, width: 22, height: 22, borderRadius: "50%", background: "#FFFFFF", border: "1.5px solid #D9D9DE", color: "#3F3F46", fontSize: 11, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {pi + 1}
                </span>
                <div className="flex flex-wrap items-center" style={{ gap: 6, minHeight: 26 }}>
                  <span style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>{title}</span>
                  {clears && (
                    <span title={`At the same time: ${ph.quorum ? `any ${ph.quorum} of ${ph.lanes} must clear` : `all ${ph.lanes} must clear`}`}
                      style={{ fontSize: 12, color: "#844506", background: "#FFF4E5", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>{clears}</span>
                  )}
                  {!together && ph.quorum && ph.rows.length > 1 && (
                    <span style={{ fontSize: 12, color: "#844506", background: "#FFF4E5", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>{ph.quorum} of {ph.rows.length}</span>
                  )}
                  <span style={{ marginLeft: "auto", fontSize: 12, color: "#6B6B76", fontVariantNumeric: "tabular-nums" }}>
                    {due(Math.max(...ph.rows.map((r) => r.days ?? 7)))}
                  </span>
                </div>
                {together && <div style={{ fontSize: 12, color: "#6B6B76" }}>At the same time</div>}
                <ul style={{ listStyle: "none", margin: "2px 0 0", padding: 0 }}>
                  {ph.rows.map((st, ri) => {
                    const name = empMap[st.approver]?.name ?? st.approver;
                    const sub = st.lane_label
                      ? laneSizes[st.lane] > 1 ? `${st.lane_label} · ${st.lane_step + 1} of ${laneSizes[st.lane]}` : st.lane_label
                      : together ? empMap[st.approver]?.designation ?? null : null;
                    return (
                      <li key={ri} className="flex items-center" style={{ gap: 10, padding: "5px 0" }}>
                        <span style={{ width: 28, height: 28, borderRadius: "50%", background: "#F1F3F6", color: "#27272A", fontSize: 10.5, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          {initials(name)}
                        </span>
                        <span className="flex flex-col min-w-0" style={{ flex: 1 }}>
                          <span title={empMap[st.approver]?.designation ?? undefined} style={{ fontSize: 13, color: "#0F0F12" }}>{name}</span>
                          {sub && <span style={{ fontSize: 12, color: "#6B6B76" }}>{sub}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {notified.length > 0 && (
        <section style={card}>
          <div style={{ padding: "14px 18px", borderBottom: "1px solid #EEF0F4" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Who will be notified</h2>
          </div>
          <div className="flex flex-wrap" style={{ gap: 6, padding: "14px 18px" }}>
            {notified.map((n) => (
              <span key={n.id} className="inline-flex items-center" style={{ gap: 6, height: 26, padding: "0 9px", borderRadius: 7, background: "#F3F5F8", border: "1px solid #ECEEF2", fontSize: 12.5, color: "#0F0F12" }}>
                <User size={11} /> {n.name}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Gate pass notice */}
      {gatePass && (
        <div className="flex items-start gap-3" style={{ padding: "14px 16px", borderRadius: 14, background: "#FEF3E2", border: "1px solid #F4D4B4" }}>
          <Link2 size={14} style={{ color: "#844506", marginTop: 2, flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500, color: "#844506" }}>Gate Pass Revocation will be auto-submitted</div>
            <div style={{ fontSize: 12.5, marginTop: 2, color: "#844506" }}>Card #{gatePass} will be revoked upon full approval of this form.</div>
          </div>
        </div>
      )}
    </>
  );
}
