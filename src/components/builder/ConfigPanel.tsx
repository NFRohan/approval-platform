import { SlabTable } from "./SlabTable";
import { useEffect, useRef, useState } from "react";
import { Trash } from "lucide-react";
import type { PlacedField } from "./types";
import { db } from "@/lib/db";

type Tab = "field" | "validation" | "routing";

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!on)}
      role="switch"
      aria-checked={on}
      className="cursor-pointer relative shrink-0 rounded-full"
      style={{ width: 32, height: 18, background: on ? "#E2136E" : "#DCDCE0", transition: "background 120ms", border: "none" }}
    >
      <span
        className="absolute rounded-full bg-white"
        style={{ top: 2, left: on ? 16 : 2, width: 14, height: 14, boxShadow: "0 1px 2px rgba(0,0,0,0.15)", transition: "left 120ms" }}
      />
    </button>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  fontSize: 13,
  border: "1px solid #EAEAEC",
  borderRadius: 6,
  background: "#fff",
  color: "#0F0F12",
  boxSizing: "border-box",
  fontFamily: "inherit",
};

const numInputStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontSize: 13,
  border: "1px solid #EAEAEC",
  borderRadius: 6,
  background: "#fff",
  color: "#0F0F12",
  width: 80,
  boxSizing: "border-box",
  fontFamily: "inherit",
};

function OptionsEditor({ options, onChange }: { options: string[]; onChange: (opts: string[]) => void }) {
  const [text, setText] = useState(() => options.join("\n"));

  // Sync if options change externally (field switch resets via key, but guard anyway)
  useEffect(() => {
    setText(options.join("\n"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.join("\x00")]);

  function flush(raw: string) {
    const filtered = raw.split("\n").filter((s) => s.trim().length > 0);
    onChange(filtered);
    setText(filtered.join("\n"));
  }

  return (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => flush(e.target.value)}
      rows={5}
      placeholder={"Option A\nOption B\nOption C"}
      style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
    />
  );
}

function FormulaEditor({
  field,
  allFields,
  onChange,
}: {
  field: PlacedField;
  allFields: PlacedField[];
  onChange: (p: Partial<PlacedField>) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [formula, setFormula] = useState(field.formula ?? "");

  useEffect(() => {
    setFormula(field.formula ?? "");
  }, [field.id]);

  const numericFields = allFields.filter(
    (f) => f.id !== field.id && ["number", "money", "rating"].includes(f.kind),
  );

  const FUNC_CHIPS = ["ROUND()", "FLOOR()", "CEILING()", "MAX(,)", "MIN(,)", "AVERAGE(,)", "ABS()"];
  const SYS_VARS = ["{DEPT_BUDGET}", "{ALLOWANCE}", "{PETTY_CASH}"];

  function insertRaw(text: string) {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? formula.length;
    const end = ta?.selectionEnd ?? formula.length;
    const next = formula.slice(0, start) + text + formula.slice(end);
    setFormula(next);
    onChange({ formula: next });
    setTimeout(() => {
      if (!ta) return;
      const cursor = start + text.length;
      ta.selectionStart = cursor;
      ta.selectionEnd = cursor;
      ta.focus();
    }, 0);
  }

  function insertToken(label: string) {
    insertRaw(`{${label}}`);
  }

  return (
    <div className="flex flex-col gap-2.5">
      <textarea
        ref={textareaRef}
        rows={3}
        style={{ ...inputStyle, resize: "vertical", fontFamily: "var(--font-mono, monospace)", fontSize: 12.5 }}
        value={formula}
        placeholder="{Quantity} * {Unit Price}"
        onChange={(e) => {
          setFormula(e.target.value);
          onChange({ formula: e.target.value });
        }}
      />
      <p style={{ fontSize: 11, color: "#6B6B76", lineHeight: 1.5, margin: 0 }}>
        Reference fields with <code style={{ background: "#F2F4F7", padding: "1px 4px", borderRadius: 3 }}>{"{Field Label}"}</code>. Supports arithmetic and math functions.
      </p>

      <div>
        <p style={{ fontSize: 11, color: "#9A9AA3", marginBottom: 5 }}>Functions:</p>
        <div className="flex flex-wrap gap-1.5">
          {FUNC_CHIPS.map((fn) => (
            <button
              key={fn}
              onClick={() => insertRaw(fn)}
              style={{ padding: "3px 9px", fontSize: 11, borderRadius: 9999, border: "1px solid #DBEAFE", background: "#EEF4FB", color: "#27272A", cursor: "pointer", fontFamily: "var(--font-mono, monospace)" }}
            >
              {fn}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p style={{ fontSize: 11, color: "#9A9AA3", marginBottom: 5 }}>System variables:</p>
        <div className="flex flex-wrap gap-1.5">
          {SYS_VARS.map((v) => (
            <button
              key={v}
              onClick={() => insertRaw(v)}
              style={{ padding: "3px 9px", fontSize: 11, borderRadius: 9999, border: "1px solid #E0EBE4", background: "#F2F6F2", color: "#283D2F", cursor: "pointer", fontFamily: "var(--font-mono, monospace)" }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {numericFields.length > 0 && (
        <div>
          <p style={{ fontSize: 11, color: "#9A9AA3", marginBottom: 5 }}>Fields:</p>
          <div className="flex flex-wrap gap-1.5">
            {numericFields.map((f) => (
              <button
                key={f.id}
                onClick={() => insertToken(f.label)}
                style={{ padding: "3px 9px", fontSize: 11, borderRadius: 9999, border: "1px solid #EAEAEC", background: "#F7F8FA", color: "#27272A", cursor: "pointer", fontFamily: "var(--font-mono, monospace)" }}
              >
                {"{" + f.label + "}"}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FieldTab({ field, allFields, onChange, onDelete }: { field: PlacedField; allFields: PlacedField[]; onChange: (p: Partial<PlacedField>) => void; onDelete: () => void }) {
  const showOptions = field.kind === "select" || field.kind === "dept" || field.kind === "multi_select";
  const showPlaceholder = ["text", "email", "phone", "textarea", "number", "money", "checkbox"].includes(field.kind);
  const showMaxStars = field.kind === "rating";

  return (
    <div className="flex flex-col gap-3.5" style={{ padding: 16 }}>
      <label className="flex flex-col gap-1.5">
        <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Field Label</span>
        <input value={field.label} onChange={(e) => onChange({ label: e.target.value })} style={inputStyle} />
      </label>

      {field.kind !== "calculation" && (
        <div className="flex items-center justify-between rounded-md" style={{ padding: "10px 12px", border: "1px solid #EAEAEC" }}>
          <div>
            <div className="font-medium" style={{ fontSize: 12.5, color: "#0F0F12" }}>Required</div>
            <div style={{ fontSize: 11, color: "#9A9AA3" }}>Cannot submit without value</div>
          </div>
          <Toggle on={field.required} onChange={(v) => onChange({ required: v })} />
        </div>
      )}

      <label className="flex flex-col gap-1.5">
        <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Helper text</span>
        <input
          value={field.helper}
          placeholder="Optional guidance shown below the field"
          onChange={(e) => onChange({ helper: e.target.value })}
          style={inputStyle}
        />
      </label>

      {(field.kind === "text" || field.kind === "textarea") && (
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Starts filled with</span>
          <textarea
            aria-label="Starts filled with"
            value={field.prefill ?? ""}
            placeholder="Text every new request begins with, e.g. Finance's standing notes; the requester can edit it"
            onChange={(e) => onChange({ prefill: e.target.value })}
            rows={3}
            style={{ ...inputStyle, resize: "vertical" }}
          />
        </label>
      )}

      {showPlaceholder && (
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Placeholder</span>
          <input
            value={field.placeholder ?? ""}
            placeholder="Shown inside the empty input"
            onChange={(e) => onChange({ placeholder: e.target.value })}
            style={inputStyle}
          />
        </label>
      )}

      {showOptions && (
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Options (one per line)</span>
          <OptionsEditor options={field.options ?? []} onChange={(opts) => onChange({ options: opts })} />
        </label>
      )}

      {field.kind === "reviewer" && <ReviewerSettings field={field} onChange={onChange} />}

      {field.kind === "multi_select" && (
        <div className="flex items-center justify-between rounded-md" style={{ padding: "10px 12px", border: "1px solid #EAEAEC" }}>
          <div>
            <div className="font-medium" style={{ fontSize: 12.5, color: "#0F0F12" }}>Allow adding more</div>
            <div style={{ fontSize: 11, color: "#9A9AA3" }}>The requester can add an option of their own</div>
          </div>
          <Toggle on={!!field.allowOther} onChange={(v) => onChange({ allowOther: v })} />
        </div>
      )}

      {field.kind === "calculation" && (
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Formula</span>
          <FormulaEditor field={field} allFields={allFields} onChange={onChange} />
        </label>
      )}

      {showMaxStars && (
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Max stars</span>
          <div className="flex items-center gap-3">
            {[3, 5, 7, 10].map((n) => {
              const active = (field.validation?.maxStars ?? 5) === n;
              return (
                <button
                  key={n}
                  onClick={() => onChange({ validation: { ...field.validation, maxStars: n } })}
                  style={{
                    padding: "4px 12px",
                    fontSize: 12,
                    fontWeight: active ? 600 : 400,
                    borderRadius: 6,
                    border: `1px solid ${active ? "var(--color-brand-500)" : "#EAEAEC"}`,
                    background: active ? "#EEF4FB" : "#fff",
                    color: active ? "var(--color-brand-500)" : "#3F3F46",
                    cursor: "pointer",
                  }}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </label>
      )}

      <div style={{ borderTop: "1px solid #F2F4F7", paddingTop: 12, marginTop: 4 }}>
        <button
          onClick={onDelete}
          className="inline-flex items-center gap-1.5 cursor-pointer"
          style={{ fontSize: 12, color: "#6B6B76", background: "transparent", border: "none" }}
        >
          <Trash size={12} /> Delete field
        </button>
      </div>
    </div>
  );
}

function ValidationTab({ field, onChange }: { field: PlacedField; onChange: (p: Partial<PlacedField>) => void }) {
  const isText = ["text", "textarea", "email", "phone"].includes(field.kind);
  const isNumeric = ["number", "money"].includes(field.kind);
  const isSelect = ["select", "multi_select"].includes(field.kind);

  const val = field.validation ?? {};

  if (!isText && !isNumeric && !isSelect) {
    return (
      <div style={{ padding: "40px 20px", textAlign: "center" }}>
        <p style={{ fontSize: 12.5, color: "#9A9AA3", lineHeight: 1.6 }}>
          No validation options available for <strong>{field.kind}</strong> fields.
        </p>
      </div>
    );
  }

  function patch(v: Partial<PlacedField["validation"]>) {
    onChange({ validation: { ...val, ...v } });
  }

  return (
    <div className="flex flex-col gap-4" style={{ padding: 16 }}>
      {isText && (
        <>
          <div className="flex flex-col gap-1.5">
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Character limits</span>
            <div className="flex items-center gap-3">
              <div className="flex flex-col gap-1">
                <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Min</span>
                <input
                  type="number"
                  min={0}
                  style={numInputStyle}
                  value={val.minLength ?? ""}
                  placeholder="—"
                  onChange={(e) => patch({ minLength: e.target.value ? Number(e.target.value) : undefined })}
                />
              </div>
              <span style={{ marginTop: 18, color: "#DCDCE0" }}>—</span>
              <div className="flex flex-col gap-1">
                <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Max</span>
                <input
                  type="number"
                  min={0}
                  style={numInputStyle}
                  value={val.maxLength ?? ""}
                  placeholder="—"
                  onChange={(e) => patch({ maxLength: e.target.value ? Number(e.target.value) : undefined })}
                />
              </div>
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Pattern (regex)</span>
            <input
              style={{ ...inputStyle, fontFamily: "var(--font-mono, monospace)", fontSize: 12 }}
              value={val.pattern ?? ""}
              placeholder="e.g. ^[A-Z]{3}-\d{4}$"
              onChange={(e) => patch({ pattern: e.target.value || undefined })}
            />
            <span style={{ fontSize: 11, color: "#9A9AA3" }}>Leave blank for no pattern constraint</span>
          </label>
        </>
      )}

      {isNumeric && (
        <div className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>
            Value range
          </span>
          <div className="flex items-center gap-3">
            <div className="flex flex-col gap-1">
              <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Min</span>
              <input
                type="number"
                style={numInputStyle}
                value={val.min ?? ""}
                placeholder="—"
                onChange={(e) => patch({ min: e.target.value ? Number(e.target.value) : undefined })}
              />
            </div>
            <span style={{ marginTop: 18, color: "#DCDCE0" }}>—</span>
            <div className="flex flex-col gap-1">
              <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Max</span>
              <input
                type="number"
                style={numInputStyle}
                value={val.max ?? ""}
                placeholder="—"
                onChange={(e) => patch({ max: e.target.value ? Number(e.target.value) : undefined })}
              />
            </div>
          </div>
          {field.kind === "money" && (
            <p style={{ fontSize: 11, color: "#9A9AA3", marginTop: 4 }}>
              The slab routing (Finance Routing tab) uses separate thresholds.
            </p>
          )}
        </div>
      )}

      {isSelect && (
        <div className="flex flex-col gap-1.5">
          <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Selection limits</span>
          <div className="flex items-center gap-3">
            <div className="flex flex-col gap-1">
              <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Min choices</span>
              <input
                type="number"
                min={0}
                style={numInputStyle}
                value={val.min ?? ""}
                placeholder="—"
                onChange={(e) => patch({ min: e.target.value ? Number(e.target.value) : undefined })}
              />
            </div>
            <span style={{ marginTop: 18, color: "#DCDCE0" }}>—</span>
            <div className="flex flex-col gap-1">
              <span style={{ fontSize: 10.5, color: "#6B6B76" }}>Max choices</span>
              <input
                type="number"
                min={0}
                style={numInputStyle}
                value={val.max ?? ""}
                placeholder="—"
                onChange={(e) => patch({ max: e.target.value ? Number(e.target.value) : undefined })}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RoutingTab({ field, formTemplateId }: { field: PlacedField; formTemplateId?: string | null }) {
  if (field.kind === "money") {
    return (
      <div>
        <div style={{ padding: "12px 16px 8px" }}>
          <div className="rounded-md flex items-center gap-2" style={{ padding: "8px 10px", background: "#F8F3EF", border: "1px solid #D5C0B2" }}>
            <span style={{ fontSize: 11.5, color: "#835E46", lineHeight: 1.45 }}>
              The finance approver is selected automatically based on the amount the submitter enters.
            </span>
          </div>
        </div>
        <SlabTable formTemplateId={formTemplateId} />
      </div>
    );
  }

  return (
    <div style={{ padding: "40px 20px", textAlign: "center" }}>
      <p style={{ fontSize: 12.5, color: "#9A9AA3", lineHeight: 1.6, margin: 0 }}>
        No routing rules apply to this field type.
      </p>
      <p style={{ fontSize: 11.5, color: "#C4C4C4", lineHeight: 1.5, margin: "8px 0 0" }}>
        Add a <strong>Money Amount</strong> field to enable slab-based finance approver routing.
      </p>
    </div>
  );
}

export function ConfigPanel({
  field,
  onChange,
  onDelete,
  allFields = [],
  formTemplateId,
  readOnly = false,
  emptyState,
  onDeselect,
}: {
  /** Back to the form's own settings, with no field selected. */
  onDeselect?: () => void;
  /** What shows with no field selected: the form's own settings. */
  emptyState?: React.ReactNode;
  field: PlacedField | null;
  onChange: (patch: Partial<PlacedField>) => void;
  onDelete: () => void;
  allFields?: PlacedField[];
  formTemplateId?: string | null;
  /** Somebody who may not design this form sees its settings but cannot type into them. */
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("field");

  const tabs: { id: Tab; label: string }[] = [
    { id: "field", label: "Field" },
    { id: "validation", label: "Validation" },
    { id: "routing", label: "Routing" },
  ];

  return (
    <aside
      key={field?.id ?? "none"}
      aria-label="Configuration"
      className="flex flex-col min-h-0 overflow-hidden"
      style={{ flex: "0 0 340px", width: 340, border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)" }}
    >
      {/* What it configures: the field picked on the canvas, or the form itself */}
      <div style={{ padding: "12px 12px 0" }}>
        <div className="flex" style={{ gap: 2, padding: 3, background: "#F3F5F8", borderRadius: 10 }}>
          {([["field", "Field"], ["form", "Form settings"]] as const).map(([k, label]) => {
            const on = k === "field" ? !!field : !field;
            const off = k === "field" ? !field : !(field && onDeselect && emptyState);
            return (
              <button key={k} type="button" aria-pressed={on} disabled={off && !on}
                      onClick={() => { if (k === "form" && field) onDeselect?.(); }}
                      title={k === "form" ? "The form's own settings: who can raise it, after approval, classification" : field ? field.label : "Pick a field on the form"}
                      style={{ flex: 1, height: 30, border: 0, borderRadius: 8, fontSize: 13, cursor: on || off ? "default" : "pointer",
                               ...(on ? { background: "#FFFFFF", color: "#0F0F12", fontWeight: 500, boxShadow: "0 1px 2px rgba(16,16,24,0.08)" } : { background: "transparent", color: "#6B6B76" }) }}>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {!field ? (
        emptyState ? <div className="scroll-thin flex-1 overflow-auto">{emptyState}</div> : (
        <div className="text-center" style={{ padding: "48px 24px", fontSize: 12.5, color: "#9A9AA3" }}>
          Select a field on the canvas to configure it.
        </div>
        )
      ) : (
        <>
          {/* Tab bar */}
          <div role="tablist" aria-label="Field settings" className="flex" style={{ gap: 2, margin: "10px 12px 2px", borderBottom: "1px solid #EEF0F4" }}>
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className="flex-1 cursor-pointer"
                style={{
                  height: 34,
                  fontSize: 13,
                  fontWeight: tab === t.id ? 500 : 400,
                  color: tab === t.id ? "#0F0F12" : "#6B6B76",
                  background: "transparent",
                  border: "none",
                  borderBottom: `2px solid ${tab === t.id ? "#E2136E" : "transparent"}`,
                  marginBottom: -1,
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <fieldset disabled={readOnly} className="scroll-thin flex-1 overflow-auto" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            {tab === "field" && <FieldTab field={field} allFields={allFields} onChange={onChange} onDelete={onDelete} />}
            {tab === "validation" && <ValidationTab field={field} onChange={onChange} />}
            {tab === "routing" && <RoutingTab field={field} formTemplateId={formTemplateId} />}
          </fieldset>
        </>
      )}
    </aside>
  );
}

/**
 * A reviewer is chosen by the requester from one department; the whole
 * department can be copied on the request.
 */
function ReviewerSettings({ field, onChange }: { field: PlacedField; onChange: (p: Partial<PlacedField>) => void }) {
  const [teams, setTeams] = useState<string[]>([]);
  useEffect(() => {
    void db.from("departments").select("name").order("name").then(({ data }) =>
      setTeams(((data ?? []) as { name: string }[]).map((d) => d.name)));
  }, []);
  return (
    <>
      <label className="flex flex-col gap-1.5">
        <span style={{ fontSize: 11.5, fontWeight: 500, color: "#27272A" }}>Chosen from</span>
        <select value={field.team ?? ""} onChange={(e) => onChange({ team: e.target.value || undefined })} style={inputStyle}>
          <option value="">Choose a department…</option>
          {teams.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <div className="flex items-center justify-between rounded-md" style={{ padding: "10px 12px", border: "1px solid #EAEAEC" }}>
        <div>
          <div className="font-medium" style={{ fontSize: 12.5, color: "#0F0F12" }}>Copy the whole team</div>
          <div style={{ fontSize: 11, color: "#9A9AA3" }}>Everyone in it is CC'd on the request</div>
        </div>
        <Toggle on={!!field.ccTeam} onChange={(v) => onChange({ ccTeam: v })} />
      </div>
      <div style={{ fontSize: 11, color: "#6B6B76", lineHeight: 1.45 }}>
        To route an approval step to the chosen person, give the step the role
        <code style={{ marginLeft: 4 }}>answer:{field.label}</code>.
      </div>
    </>
  );
}
