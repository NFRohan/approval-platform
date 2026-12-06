import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FormSettingsPanel } from "@/components/builder/FormSettingsPanel";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { Code2, Download, Eye, Upload } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { AccessBanner, useBuilderAccess, type BuilderAccess } from "@/components/builder/access";
import { FieldPalette } from "@/components/builder/FieldPalette";
import { Canvas } from "@/components/builder/Canvas";
import { ConfigPanel } from "@/components/builder/ConfigPanel";
import { BuilderChrome, PrimaryButton, SecondaryButton } from "@/components/builder/BuilderChrome";
import { LivePreview } from "@/components/builder/LivePreview";
import { DEFAULT_LABELS, DEFAULT_OPTIONS, isLayout, isPermission } from "@/components/builder/palette";
import type { FieldKind, PlacedField } from "@/components/builder/types";
import { toast } from "sonner";

const DEFAULT_FORM_NAME = "Untitled form";

// The builder takes one search parameter, the form; a plain check rather
// than a schema library, which was 50 KB of every page's first download.
const builderSearch = (s: Record<string, unknown>): { templateId?: string } =>
  typeof s.templateId === "string" && s.templateId ? { templateId: s.templateId } : {};

export const Route = createFileRoute("/builder/")({
  validateSearch: builderSearch,
  head: () => ({
    meta: [
      { title: "Form Builder · Admin Services Portal" },
      { name: "description", content: "Design forms with smart fields, slab routing, and embedded sub-forms." },
    ],
  }),
  component: BuilderPage,
});

type FieldConfig = {
  helper?: string;
  options?: string[];
  placeholder?: string;
  validation?: PlacedField["validation"];
};

function InitOverlay({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col relative" style={{ minWidth: 0 }}>
      {children}
      {active && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ background: "rgba(255,255,255,0.75)", backdropFilter: "blur(2px)", zIndex: 10 }}
        >
          <div className="flex items-center gap-2.5 rounded-xl" style={{ padding: "12px 20px", background: "#fff", border: "1px solid #EAEAEC", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", fontSize: 13, color: "#3F3F46" }}>
            <span
              className="inline-block rounded-full"
              style={{ width: 14, height: 14, border: "2px solid #EAEAEC", borderTopColor: "var(--color-brand-500)", animation: "spin 0.7s linear infinite" }}
            />
            Setting up form…
          </div>
        </div>
      )}
    </div>
  );
}

function BuilderPage() {
  const access = useBuilderAccess();
  const search = Route.useSearch();
  // Somebody who cannot design does not get a new draft made for them —
  // the database would refuse it — but a choice of forms to look at, or
  // to change the task settings of.
  if (!search.templateId && access !== "full") return <FormPicker access={access} />;
  return <BuilderEditor />;
}

function FormPicker({ access }: { access: BuilderAccess }) {
  const [forms, setForms] = useState<{ id: string; name: string; status: string | null }[] | null>(null);
  useEffect(() => {
    void db.from("form_templates").select("id, name, status").order("name").then(({ data }) => setForms((data ?? []) as never));
  }, []);
  return (
    <div className="h-full flex flex-col bg-white overflow-auto">
      <AccessBanner access={access} />
      <div className="max-w-2xl w-full mx-auto" style={{ padding: "28px 24px" }}>
        <h1 style={{ fontSize: 20, fontWeight: 650, color: "#0F0F12", margin: "0 0 4px" }}>Workflows</h1>
        <p style={{ fontSize: 13, color: "#6B6B76", margin: "0 0 16px" }}>
          {access === "settings" ? "Choose a workflow to change its task settings." : "Choose a workflow to look at."}
        </p>
        <div className="flex flex-col gap-2" data-testid="workflow-picker">
          {(forms ?? []).map((f) => (
            <Link
              key={f.id}
              to="/builder"
              search={{ templateId: f.id }}
              className="flex items-center justify-between rounded-lg"
              style={{ padding: "11px 14px", border: "1px solid #EAEAEC", textDecoration: "none", color: "#0F0F12", fontSize: 13.5 }}
            >
              <span>{f.name}</span>
              <span style={{ fontSize: 11.5, color: "#9A9AA3" }}>{f.status}</span>
            </Link>
          ))}
          {forms === null && <div style={{ fontSize: 13, color: "#9A9AA3" }}>Loading…</div>}
        </div>
      </div>
    </div>
  );
}

function BuilderEditor() {
  const { currentUser } = useCurrentUser();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const access = useBuilderAccess(search.templateId ?? null);
  // Without forms.build nothing here is saved; the database would refuse
  // it, and an edit that silently goes nowhere is worse than none.
  const readOnly = access !== "full";

  const [templateId, setTemplateId] = useState<string | null>(search.templateId ?? null);
  const [formName, setFormName] = useState(DEFAULT_FORM_NAME);
  const [fields, setFields] = useState<PlacedField[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedAgo, setSavedAgo] = useState<string>("just now");
  const [isPreview, setIsPreview] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);
  // True only while an existing form loads. A new form is not saved until
  // its designer saves it (Save draft, Next, or an import): opening the
  // builder used to leave an "Untitled form" draft behind every time.
  const [isInitializing, setIsInitializing] = useState(!!search.templateId);
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (search.templateId) {
        const { data } = await db
          .from("form_templates")
          .select("id, name")
          .eq("id", search.templateId)
          .maybeSingle();
        if (cancelled || !data) return;
        setTemplateId(data.id);
        setFormName(data.name);
        const { data: existing } = await db
          .from("form_fields")
          .select("*")
          .eq("form_template_id", data.id)
          .order("order_index");
        if (cancelled) return;
        setFields(
          (existing ?? []).map((row) => {
            const cfg = (row.field_config as FieldConfig | null) ?? {};
            const kind = (row.field_type ?? "text") as FieldKind;
            return {
              id: row.id,
              kind,
              label: row.field_name ?? DEFAULT_LABELS[kind] ?? "Field",
              required: row.is_required ?? false,
              helper: cfg.helper ?? "",
              options: cfg.options,
              placeholder: cfg.placeholder,
              validation: cfg.validation,
              formula: (cfg as { formula?: string }).formula,
              team: (cfg as { team?: string }).team,
              ccTeam: (cfg as { ccTeam?: boolean }).ccTeam,
              allowOther: (cfg as { allowOther?: boolean }).allowOther,
              prefill: (cfg as { prefill?: string }).prefill,
              order_index: row.order_index ?? 0,
            };
          }),
        );
        setIsInitializing(false);
        return;
      }

    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedField = fields.find((f) => f.id === selectedId) ?? null;

  // A new form saved for the first time: the form, then every field on the
  // page. Returns its id (the existing one, once saved).
  async function saveDraft(): Promise<string | null> {
    if (templateId) return templateId;
    if (readOnly) return null;
    setSaving(true);
    const { data, error } = await db
      .from("form_templates")
      .insert({ name: formName.trim() || DEFAULT_FORM_NAME, status: "draft", category: "HR", created_by: currentUser.employee_id })
      .select("id")
      .single();
    if (error || !data) {
      setSaving(false);
      toast.error("Could not save the draft: " + (error?.message ?? "no reply"));
      return null;
    }
    if (fields.length) {
      const { error: fe } = await db.from("form_fields").insert(fields.map((field, i) => ({
        id: field.id,
        form_template_id: data.id,
        field_name: field.label,
        field_type: field.kind,
        is_required: field.required,
        order_index: i,
        field_config: { helper: field.helper, options: field.options, placeholder: field.placeholder, validation: field.validation, formula: field.formula, team: field.team, ccTeam: field.ccTeam, allowOther: field.allowOther, prefill: field.prefill || undefined },
      })));
      if (fe) toast.error("The draft is saved, but its fields were not: " + fe.message);
    }
    setSaving(false);
    setTemplateId(data.id);
    setSavedAgo("just now");
    // The address names the form, so a reload or the next step finds it.
    void navigate({ to: "/builder", search: { templateId: data.id }, replace: true });
    toast.success("Draft saved");
    return data.id;
  }

  // Leaving with an unsaved new form loses it: say so first.
  useEffect(() => {
    if (templateId || readOnly || fields.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [templateId, readOnly, fields.length]);

  async function persistInsert(field: PlacedField) {
    if (!templateId || readOnly) return;
    const { error } = await db.from("form_fields").insert({
      id: field.id,
      form_template_id: templateId,
      field_name: field.label,
      field_type: field.kind,
      is_required: field.required,
      order_index: field.order_index,
      field_config: { helper: field.helper, options: field.options, placeholder: field.placeholder, validation: field.validation, formula: field.formula, team: field.team, ccTeam: field.ccTeam, allowOther: field.allowOther, prefill: field.prefill || undefined },
    });
    if (error) toast.error("Failed to save field: " + error.message);
    else setSavedAgo("just now");
  }

  async function persistUpdate(field: PlacedField) {
    if (!templateId || readOnly) return;
    const { error } = await db
      .from("form_fields")
      .update({
        field_name: field.label,
        is_required: field.required,
        order_index: field.order_index,
        field_config: { helper: field.helper, options: field.options, placeholder: field.placeholder, validation: field.validation, formula: field.formula, team: field.team, ccTeam: field.ccTeam, allowOther: field.allowOther, prefill: field.prefill || undefined },
      })
      .eq("id", field.id);
    if (!error) setSavedAgo("just now");
  }

  async function persistDelete(id: string) {
    if (readOnly) return;
    await db.from("form_fields").delete().eq("id", id);
  }

  /**
   * The finance ladder only means anything while there is an amount to
   * measure. Removing the last money field used to leave the slab rule
   * and its bands in place, and build_approval_chain would then run with
   * an amount of zero — resolving the lowest band alone and asking
   * nobody above it, silently.
   */
  async function dropSlabsIfNoMoneyField(remaining: PlacedField[]) {
    if (!templateId || readOnly) return;
    if (remaining.some((f) => f.kind === "money")) return;

    const { data: slabs } = await db
      .from("approval_slabs")
      .select("id")
      .eq("form_template_id", templateId);
    const { data: rules } = await db
      .from("approval_rules")
      .select("id")
      .eq("form_template_id", templateId)
      .eq("label", "slab_finance");
    if ((slabs ?? []).length === 0 && (rules ?? []).length === 0) return;

    await db.from("approval_slabs").delete().eq("form_template_id", templateId);
    await db
      .from("approval_rules")
      .delete()
      .eq("form_template_id", templateId)
      .eq("label", "slab_finance");
    toast.info("Finance approval bands removed — they needed an amount field.");
  }

  async function persistReorder(next: PlacedField[]) {
    if (!templateId || readOnly) return;
    await Promise.all(
      next.map((f, i) => db.from("form_fields").update({ order_index: i }).eq("id", f.id)),
    );
  }

  // A field from the library, at a place in the form: dropped there, or
  // clicked (the end).
  function addField(kind: FieldKind, at: number) {
    if (readOnly) {
      toast.info("Changing the form needs the Workflow designer role.");
      return;
    }
    const newField: PlacedField = {
      id: crypto.randomUUID(),
      kind,
      label: DEFAULT_LABELS[kind],
      required: false,
      helper: "",
      options: DEFAULT_OPTIONS[kind] ? [...DEFAULT_OPTIONS[kind]!] : undefined,
      placeholder: undefined,
      order_index: at,
    };
    const next = [...fields.slice(0, at), newField, ...fields.slice(at)]
      .map((f, i) => ({ ...f, order_index: i }));
    setFields(next);
    setSelectedId(newField.id);
    // Inserting in the middle shifts everything after it, so the whole
    // order has to be written, not just the new row.
    void persistInsert(newField).then(() => {
      if (at < fields.length) void persistReorder(next);
    });
  }

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over) return;
    if (readOnly) {
      toast.info("Changing the form needs the Workflow designer role.");
      return;
    }

    const fromPalette = active.data.current?.from === "palette";
    if (fromPalette) {
      const kind = active.data.current?.kind as FieldKind;
      // Where it was dropped, not the end. This branch ignored `over`
      // entirely and always appended, while the reorder branch below it
      // reads `over` correctly — so dropping between two fields sent the
      // new one to the bottom.
      const overIndex = fields.findIndex((f) => f.id === over.id);
      addField(kind, overIndex < 0 ? fields.length : overIndex);
      return;
    }

    if (active.id !== over.id) {
      const oldIndex = fields.findIndex((f) => f.id === active.id);
      const newIndex = fields.findIndex((f) => f.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return;
      const next = arrayMove(fields, oldIndex, newIndex).map((f, i) => ({ ...f, order_index: i }));
      setFields(next);
      void persistReorder(next);
    }
  }

  function updateSelected(patch: Partial<PlacedField>) {
    if (!selectedField) return;
    const updated: PlacedField = { ...selectedField, ...patch };
    setFields((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    void persistUpdate(updated);
  }

  function deleteField(id: string) {
    const remaining = fields.filter((f) => f.id !== id);
    setFields(remaining);
    if (selectedId === id) setSelectedId(null);
    void persistDelete(id).then(() => dropSlabsIfNoMoneyField(remaining));
  }

  function duplicateField(id: string) {
    const idx = fields.findIndex((f) => f.id === id);
    if (idx < 0) return;
    const original = fields[idx];
    const newField: PlacedField = {
      ...original,
      id: crypto.randomUUID(),
      label: original.label + " (Copy)",
      order_index: idx + 1,
    };
    const before = fields.slice(0, idx + 1);
    const after = fields.slice(idx + 1);
    const next = [...before, newField, ...after].map((f, i) => ({ ...f, order_index: i }));
    setFields(next);
    setSelectedId(newField.id);
    void persistInsert(newField);
    void persistReorder(next);
  }

  function handleNext() {
    if (readOnly && !templateId) return;
    if (fields.length === 0) {
      toast.warning("Add at least one field before continuing.");
      return;
    }
    // An answer is stored against its field's label, so two fields
    // sharing one label write two rows with the same key: reopening the
    // draft recovers only one of them and the other answer is gone
    // without a word. It also breaks {token} resolution in formulas.
    const seen = new Map<string, number>();
    for (const f of fields) {
      if (isPermission(f.kind) || isLayout(f.kind)) continue;
      const key = f.label.trim().toLowerCase();
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const clashes = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
    if (clashes.length > 0) {
      toast.error(
        `Two fields share the label "${clashes[0]}". Answers are stored by label, so give each field its own.`,
      );
      return;
    }
    // Next saves a new form first: the approvers belong to a saved form.
    void (async () => {
      const id = await saveDraft();
      if (id) navigate({ to: "/builder/approvers", search: { templateId: id } });
    })();
  }

  function handleExport() {
    if (fields.length === 0) {
      toast.warning("Add some fields first before exporting.");
      return;
    }
    const payload = {
      version: 1,
      formName,
      exportedAt: new Date().toISOString(),
      fields: fields.map(({ id: _id, order_index: _order, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${formName.replace(/\s+/g, "-").toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported "${formName}"`);
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || readOnly) return;

    let parsed: { version: number; formName?: string; fields: Omit<PlacedField, "id" | "order_index">[] };
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast.error("Could not parse file — make sure it's a valid JSON export.");
      return;
    }

    if (parsed.version !== 1 || !Array.isArray(parsed.fields)) {
      toast.error("Unrecognised format. Export a form first, then import that file.");
      return;
    }

    // A new form is saved first, so the imported fields have a form to belong to.
    const tid = templateId ?? (await saveDraft());
    if (!tid) return;

    // Delete existing fields
    await db.from("form_fields").delete().eq("form_template_id", tid);

    // Assign fresh IDs and order
    const newFields: PlacedField[] = parsed.fields.map((f, i) => ({
      ...f,
      id: crypto.randomUUID(),
      order_index: i,
    }));

    if (newFields.length > 0) {
      const rows = newFields.map((field) => ({
        id: field.id,
        form_template_id: tid,
        field_name: field.label,
        field_type: field.kind,
        is_required: field.required,
        order_index: field.order_index,
        field_config: {
          helper: field.helper,
          options: field.options,
          placeholder: field.placeholder,
          validation: field.validation,
          formula: field.formula,
          team: field.team,
          ccTeam: field.ccTeam,
          allowOther: field.allowOther,
          prefill: field.prefill || undefined,
        },
      }));
      const { error } = await db.from("form_fields").insert(rows);
      if (error) {
        toast.error("Failed to import: " + error.message);
        return;
      }
    }

    // Update form name from file if provided
    if (parsed.formName && parsed.formName !== formName) {
      setFormName(parsed.formName);
      await db.from("form_templates").update({ name: parsed.formName }).eq("id", tid);
    }

    setFields(newFields);
    setSelectedId(null);
    setSavedAgo("just now");
    toast.success(`Imported ${newFields.length} field${newFields.length !== 1 ? "s" : ""} from "${file.name}"`);
  }

  return (
    <BuilderChrome formId={templateId}
      step={1}
      formName={formName}
      onFormNameChange={setFormName}
      onFormNameBlur={async () => {
        if (!templateId || readOnly) return;
        await db.from("form_templates").update({ name: formName }).eq("id", templateId);
        setSavedAgo("just now");
      }}
      savedAgo={templateId ? savedAgo : null}
      leftActions={
        <>
          <input
            ref={importFileRef}
            type="file"
            accept=".json"
            style={{ display: "none" }}
            onChange={handleImport}
          />
          <SecondaryButton onClick={() => importFileRef.current?.click()}>
            <Upload size={13} /> Import
          </SecondaryButton>
          <SecondaryButton onClick={handleExport}>
            <Download size={13} /> Export
          </SecondaryButton>
        </>
      }
      rightActions={
        <>
          {!templateId && !readOnly && (
            <SecondaryButton onClick={() => void saveDraft()}>{saving ? "Saving…" : "Save draft"}</SecondaryButton>
          )}
          <SecondaryButton onClick={() => setIsPreview((v) => !v)}>
            {isPreview ? (
              <><Code2 size={13} /> Build</>
            ) : (
              <><Eye size={13} /> Preview</>
            )}
          </SecondaryButton>
          <PrimaryButton onClick={handleNext} disabled={isInitializing || saving}>
            {isInitializing ? "Loading…" : saving ? "Saving…" : "Next →"}
          </PrimaryButton>
        </>
      }
    >
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        {isPreview ? (
          <LivePreview fields={fields} formName={formName} />
        ) : (
          <>
            <FieldPalette onAdd={(kind) => addField(kind, fields.length)} />
            <InitOverlay active={isInitializing}>
              <Canvas
                fields={fields}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onDelete={deleteField}
                onDuplicate={duplicateField}
              />
            </InitOverlay>
            <ConfigPanel
              field={selectedField}
              onChange={updateSelected}
              onDelete={() => selectedField && deleteField(selectedField.id)}
              allFields={fields}
              formTemplateId={templateId}
              readOnly={readOnly}
              emptyState={<FormSettingsPanel templateId={templateId} readOnly={readOnly} saving={saving} onSaveDraft={() => void saveDraft()} />}
              onDeselect={() => setSelectedId(null)}
            />
          </>
        )}
      </DndContext>
    </BuilderChrome>
  );
}
