import { useEffect, useState } from "react";
import { DateInput } from "@/components/DateInput";
import { Calendar, CalendarRange, FileUp, FunctionSquare, Link2, ListChecks, Mail, Pen, Phone, Sparkles, Star, User, Zap } from "lucide-react";
import { db } from "@/lib/db";
import type { FieldKind, PlacedField } from "./types";
import { PALETTE, isEmbedded, isSmart, isLayout } from "./palette";
import { inputBounds } from "@/lib/validateField";
import { evaluateFormula } from "@/lib/formula";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachment-fn";
import { toast } from "sonner";

function iconForKind(kind: FieldKind) {
  for (const sec of PALETTE) {
    const found = sec.items.find((i) => i.kind === kind);
    if (found) return found.Icon;
  }
  return null;
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  fontSize: 13.5,
  border: "1px solid #EAEAEC",
  borderRadius: 9,
  background: "#fff",
  color: "#0F0F12",
  boxSizing: "border-box",
  fontFamily: "inherit",
};

type EmployeeRow = {
  employee_id: string;
  name: string;
  designation: string | null;
  department: string | null;
};

/** Answers that want the whole width of a two-column form. */
export const WIDE_KINDS = new Set<FieldKind>(["textarea", "file", "signature", "checkbox", "multi_select", "daterange", "employee", "reviewer", "calculation",
  "linked_asset_return", "linked_gate_pass_revocation", "linked_office_access"]);

export function FieldRenderer({
  field,
  value,
  onChange,
  allFields = [],
  allValues = {},
  flat = false,
}: {
  field: PlacedField;
  value: unknown;
  onChange: (v: unknown) => void;
  allFields?: PlacedField[];
  allValues?: Record<string, unknown>;
  /**
   * As the design lays out a form being filled: a label above its input,
   * in a grid inside the section's card. Without it each field is a card
   * of its own, as the builder's canvas and preview draw it.
   */
  flat?: boolean;
}) {
  if (flat && !isLayout(field.kind)) {
    const smart = isSmart(field.kind) && field.kind !== "calculation";
    const linked = isEmbedded(field.kind);
    if (field.kind === "checkbox") {
      return (
        <div className="placed-field" style={{ gridColumn: "1 / -1" }}>
          <label className="flex items-start gap-3 cursor-pointer" style={{ fontSize: 13.5, color: "#0F0F12" }}>
            <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)}
              style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0, cursor: "pointer" }} />
            <span>
              {field.label}
              {field.required && <span aria-hidden style={{ color: "#B4372D", marginLeft: 3 }}>*</span>}
            </span>
          </label>
          {field.helper && <div style={{ marginLeft: 28, marginTop: 4, fontSize: 12.5, color: "#6B6B76" }}>{field.helper}</div>}
        </div>
      );
    }
    return (
      <div className="placed-field flex flex-col" style={{ gap: 7, minWidth: 0, gridColumn: WIDE_KINDS.has(field.kind) ? "1 / -1" : undefined }}>
        <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
          <span className="inline-flex items-baseline">
            <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{field.label}</span>
            {field.required && field.kind !== "calculation" && <span aria-label="required" style={{ color: "#B4372D", marginLeft: 3, fontSize: 13.5 }}>*</span>}
          </span>
          {/* Nothing to fill in a calculated answer, so nothing optional about it. */}
          {!field.required && field.kind !== "calculation" && <span style={{ fontSize: 12, color: "#9A9AA3" }}>Optional</span>}
          {smart && (
            <span className="inline-flex items-center" style={{ gap: 4, height: 20, padding: "0 7px", borderRadius: 6, background: "#EEF4FB", color: "#3F3F46", fontSize: 11.5 }}>
              <Zap size={11} /> Smart field
            </span>
          )}
          {linked && (
            <span className="inline-flex items-center" style={{ gap: 4, height: 20, padding: "0 7px", borderRadius: 6, background: "#EEF4FB", color: "#3F3F46", fontSize: 11.5 }}>
              <Link2 size={11} /> Embedded
            </span>
          )}
        </div>
        <FieldInput field={field} value={value} onChange={onChange} allFields={allFields} allValues={allValues} />
        {field.helper && <div style={{ fontSize: 12.5, color: "#6B6B76" }}>{field.helper}</div>}
      </div>
    );
  }

  if (isLayout(field.kind)) {
    return (
      <div className="flex items-center gap-3 my-1">
        <div style={{ flex: 1, height: 1, background: "#EAEAEC" }} />
        <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: "0.09em", color: "#6B6B76", textTransform: "uppercase", whiteSpace: "nowrap" }}>
          {field.label}
        </span>
        <div style={{ flex: 1, height: 1, background: "#EAEAEC" }} />
      </div>
    );
  }

  // Checkbox renders as a single row — no separate card header needed since the
  // label IS the checkbox text. Wrapping it in the standard card would duplicate it.
  if (field.kind === "checkbox") {
    return (
      <div style={{ padding: "14px 16px", border: "1px solid #EAEAEC", borderRadius: 10, background: "#fff" }}>
        <label className="flex items-start gap-3 cursor-pointer" style={{ fontSize: 13.5, color: "#0F0F12" }}>
          <input
            type="checkbox"
            checked={!!value}
            onChange={(e) => onChange(e.target.checked)}
            style={{ width: 16, height: 16, marginTop: 2, accentColor: "var(--color-brand-500)", flexShrink: 0, cursor: "pointer" }}
          />
          <span>
            {field.label}
            {field.required && <span style={{ color: "#DC2626", marginLeft: 3 }}>*</span>}
          </span>
        </label>
        {field.helper && (
          <div style={{ marginLeft: 28, marginTop: 6, fontSize: 11.5, color: "#6B6B76" }}>{field.helper}</div>
        )}
      </div>
    );
  }

  const Icon = iconForKind(field.kind);
  const accent = isSmart(field.kind) || isEmbedded(field.kind);
  const linked = isEmbedded(field.kind);
  const smart = isSmart(field.kind) && field.kind !== "calculation";

  return (
    <div
      className="placed-field"
      style={{
        background: "#fff",
        border: `1px solid ${accent ? "#D8E6F5" : "#EAEAEC"}`,
        borderRadius: 10,
        padding: "14px 16px",
      }}
    >
      <div className="flex items-center gap-2.5 mb-2.5 flex-wrap">
        {Icon && (
          <span
            className="inline-flex items-center justify-center rounded-md shrink-0"
            style={{
              width: 22,
              height: 22,
              background: accent ? "#EEF4FB" : "#F2F4F7",
              color: accent ? "#3F3F46" : "#3F3F46",
            }}
          >
            <Icon size={12} />
          </span>
        )}
        <span className="font-medium" style={{ fontSize: 13, color: "#0F0F12" }}>
          {field.label}
        </span>
        {field.required && <span style={{ color: "#DC2626", fontSize: 12 }}>*</span>}
        {smart && (
          <span
            className="inline-flex items-center gap-1 rounded-full font-medium"
            style={{ padding: "2px 8px", fontSize: 11, background: "#EEF4FB", color: "#3F3F46", border: "1px solid #B9D0EA" }}
          >
            <Zap size={11} /> Smart field
          </span>
        )}
        {linked && (
          <span
            className="inline-flex items-center gap-1 rounded-full font-medium"
            style={{ padding: "2px 8px", fontSize: 11, background: "#EEF4FB", color: "#3F3F46", border: "1px solid #B9D0EA" }}
          >
            <Link2 size={11} /> Embedded
          </span>
        )}
      </div>

      <FieldInput field={field} value={value} onChange={onChange} allFields={allFields} allValues={allValues} />

      {field.helper && (
        <div className="mt-2" style={{ fontSize: 11, color: "#6B6B76" }}>
          {field.helper}
        </div>
      )}
    </div>
  );
}

function FieldInput({
  field,
  value,
  onChange,
  allFields = [],
  allValues = {},
}: {
  field: PlacedField;
  value: unknown;
  onChange: (v: unknown) => void;
  allFields?: PlacedField[];
  allValues?: Record<string, unknown>;
}) {
  const k = field.kind;

  if (k === "calculation") {
    const result = field.formula
      ? evaluateFormula(field.formula, allFields, allValues, field.id)
      : null;
    const display =
      result !== null
        ? result.toLocaleString("en-US", { maximumFractionDigits: 4 })
        : field.formula
          ? "Invalid formula"
          : "No formula set";
    void onChange; // read-only — value is driven by formula evaluation
    return (
      <div
        className="flex items-center gap-2.5 rounded-md"
        style={{ padding: "10px 12px", background: "#F8FAFF", border: "1px solid #BFDBFE" }}
      >
        <FunctionSquare size={14} style={{ color: "#27272A", flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            className="font-medium tabular-nums"
            style={{ fontSize: 15, color: result !== null ? "#0F0F12" : "#9A9AA3" }}
          >
            {display}
          </div>
          {field.formula && (
            <div style={{ fontSize: 11, color: "#6B6B76", marginTop: 2, fontFamily: "var(--font-mono, monospace)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {field.formula}
            </div>
          )}
        </div>
        <span
          className="inline-flex items-center gap-1 rounded-full font-medium shrink-0"
          style={{ padding: "2px 8px", fontSize: 11, background: "#EEF4FB", color: "#27272A", border: "1px solid #BFDBFE" }}
        >
          Calculated
        </span>
      </div>
    );
  }

  if (k === "text") {
    return (
      <input
        style={inputStyle}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder ?? "Enter value…"}
      />
    );
  }
  if (k === "email") {
    return (
      <div style={{ position: "relative" }}>
        <input
          type="email"
          style={{ ...inputStyle, paddingLeft: 36 }}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "name@example.com"}
        />
        <Mail size={13} style={{ position: "absolute", left: 11, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
      </div>
    );
  }
  if (k === "phone") {
    return (
      <div style={{ position: "relative" }}>
        <input
          type="tel"
          style={{ ...inputStyle, paddingLeft: 36 }}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "+880 1X-XXXXXXXX"}
        />
        <Phone size={13} style={{ position: "absolute", left: 11, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
      </div>
    );
  }
  if (k === "rating") {
    const maxStars = field.validation?.maxStars ?? 5;
    const current = (value as number) ?? 0;
    return (
      <div className="flex items-center gap-0.5">
        {Array.from({ length: maxStars }).map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onChange(i + 1 === current ? 0 : i + 1)}
            style={{ background: "none", border: "none", cursor: "pointer", padding: "2px 3px" }}
          >
            <Star
              size={24}
              style={{ color: i < current ? "#F5800B" : "#DCDCE0", transition: "color 80ms" }}
              fill={i < current ? "#F5800B" : "none"}
            />
          </button>
        ))}
        {current > 0 && (
          <span style={{ fontSize: 12, color: "#9A9AA3", marginLeft: 8 }}>{current} / {maxStars}</span>
        )}
      </div>
    );
  }
  if (k === "multi_select") {
    // A resumed draft (or one made from a Word document) holds the answer
    // as it was stored — a JSON list, as text — rather than a list.
    const selected: string[] = Array.isArray(value) ? (value as string[])
      : typeof value === "string" && value ? (() => {
          try { const p = JSON.parse(value); return Array.isArray(p) ? p.map(String) : [value]; }
          catch { return value.split(",").map((s) => s.trim()).filter(Boolean); }
        })()
      : [];
    // Options the requester added themselves stay listed, ticked.
    const opts = [...(field.options ?? []), ...selected.filter((s) => !(field.options ?? []).includes(s))];
    return (
      <div className="flex flex-col gap-2.5">
        {opts.map((opt) => (
          <label key={opt} className="flex items-center gap-2.5 cursor-pointer" style={{ fontSize: 13, color: "#0F0F12" }}>
            <input
              type="checkbox"
              checked={selected.includes(opt)}
              onChange={(e) => {
                if (e.target.checked) onChange([...selected, opt]);
                else onChange(selected.filter((s) => s !== opt));
              }}
              style={{ width: 15, height: 15, accentColor: "var(--color-brand-500)" }}
            />
            {opt}
          </label>
        ))}
        {opts.length === 0 && !field.allowOther && (
          <span style={{ fontSize: 12, color: "#9A9AA3", fontStyle: "italic" }}>No options configured</span>
        )}
        {field.allowOther && <AddOther onAdd={(v) => { if (!selected.includes(v)) onChange([...selected, v]); }} />}
      </div>
    );
  }
  if (k === "textarea") {
    return (
      <textarea
        rows={4}
        style={{ ...inputStyle, resize: "vertical" }}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder ?? "Brief description…"}
      />
    );
  }
  if (k === "number" || k === "money") {
    return (
      <input
        type="number"
        style={inputStyle}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder ?? (k === "money" ? "0.00" : "0")}
        {...inputBounds(field)}
      />
    );
  }
  if (k === "date") {
    return (
      <DateInput aria-label={field.label} style={inputStyle} value={(value as string) ?? ""} onChange={(iso) => onChange(iso)} />
    );
  }
  if (k === "daterange") {
    const v = (value as { from?: string; to?: string }) ?? {};
    return (
      <div className="flex gap-2 items-center">
        <DateInput aria-label={`${field.label}: from`} style={inputStyle} value={v.from ?? ""} onChange={(iso) => onChange({ ...v, from: iso })} />
        <CalendarRange size={14} style={{ color: "#9A9AA3", flexShrink: 0 }} />
        <DateInput aria-label={`${field.label}: to`} style={inputStyle} min={v.from || undefined} value={v.to ?? ""} onChange={(iso) => onChange({ ...v, to: iso })} />
      </div>
    );
  }
  if (k === "select" || k === "dept") {
    const opts = field.options ?? [];
    return (
      <div style={{ position: "relative" }}>
        <select
          // The height set, not padding: the app's stylesheet fixes selects'
          // height, and this one's padding on top of it clipped the text. Its
          // arrow is the stylesheet's too (a second one was drawn here).
          style={{ ...inputStyle, appearance: "none", height: 40, paddingTop: 0, paddingBottom: 0, lineHeight: "normal" }}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Select…</option>
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (k === "checkbox") {
    return (
      <label className="flex items-center gap-2" style={{ fontSize: 13, color: "#0F0F12" }}>
        <input
          type="checkbox"
          checked={!!value}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{field.placeholder ?? "I confirm the above"}</span>
      </label>
    );
  }
  if (k === "file") {
    // The chosen File itself is handed up, so the form can upload it once
    // the submission exists; a resumed draft carries only the name of the
    // file already attached.
    const fileName = typeof value === "string" ? value : value instanceof File ? value.name : "";
    return (
      <label
        className="flex items-center gap-3 rounded-lg cursor-pointer"
        style={{ padding: "14px", border: "1px dashed #DCDCE0", background: "#F7F8FA" }}
      >
        <span
          className="inline-flex items-center justify-center rounded-md"
          style={{ width: 32, height: 32, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46" }}
        >
          <FileUp size={15} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>
            {fileName || "Click to choose a file"}
          </div>
          <div style={{ fontSize: 11.5, color: "#6B6B76", marginTop: 2 }}>
            PDF, DOCX, JPG · max {MAX_ATTACHMENT_BYTES / 1024 / 1024} MB
          </div>
        </div>
        <input
          type="file"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            // Refused here rather than by the server, which would refuse
            // it only after the whole file had been sent.
            if (file.size > MAX_ATTACHMENT_BYTES) {
              toast.error(`${file.name} is over the ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB limit`);
              return;
            }
            onChange(file);
          }}
        />
      </label>
    );
  }
  if (k === "employee") {
    return <EmployeeInput value={value as EmployeeRow | null} onChange={onChange} />;
  }
  if (k === "reviewer") {
    return <ReviewerInput team={field.team} ccTeam={!!field.ccTeam} value={(value as string) ?? ""} onChange={onChange} />;
  }
  if (k === "signature") {
    return (
      <div>
        <input
          style={inputStyle}
          placeholder="Type your full name to sign"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="mt-1 flex items-center gap-1" style={{ fontSize: 11, color: "#6B6B76" }}>
          <Pen size={11} /> Typed signature accepted
        </div>
      </div>
    );
  }
  if (k.startsWith("gen_")) {
    return (
      <div
        className="rounded-md"
        style={{
          padding: "10px 12px",
          background: "#F7F8FA",
          border: "1px solid #EAEAEC",
          fontSize: 12.5,
          color: "#6B6B76",
          fontStyle: "italic",
        }}
      >
        Auto-populated from Employee ID
      </div>
    );
  }
  if (isEmbedded(k)) {
    const labels: Record<string, string> = {
      linked_gate_pass_revocation: "Gate Pass Revocation",
      linked_office_access: "Office Access Request",
      linked_asset_return: "Asset Return Form",
    };
    return (
      <div
        className="rounded-lg"
        style={{ padding: "12px 14px", border: "1px dashed #D8E6F5", background: "#F5F9FD" }}
      >
        <label className="flex items-start gap-2" style={{ fontSize: 12.5, color: "#27272A" }}>
          <input
            type="checkbox"
            checked={!!value}
            onChange={(e) => onChange(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong>{labels[k]}</strong> will be auto-submitted on form approval.
          </span>
        </label>
      </div>
    );
  }
  // permissions — non-employee facing
  return (
    <div style={{ fontSize: 11, color: "#9A9AA3", fontStyle: "italic" }}>
      (Permission rule — not shown to submitter)
    </div>
  );
}

function EmployeeInput({
  value,
  onChange,
}: {
  value: EmployeeRow | null;
  onChange: (v: EmployeeRow | null) => void;
}) {
  const [id, setId] = useState((value as EmployeeRow | null)?.employee_id ?? "");
  const [loading, setLoading] = useState(false);
  const [emp, setEmp] = useState<EmployeeRow | null>(value ?? null);

  useEffect(() => {
    if (value && value.employee_id !== id) setId(value.employee_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  async function lookup() {
    if (!id.trim()) return;
    setLoading(true);
    const { data } = await db
      .from("employees")
      .select("employee_id, name, designation, department")
      .eq("employee_id", id.trim())
      .maybeSingle();
    setLoading(false);
    if (data) {
      setEmp(data as EmployeeRow);
      onChange(data as EmployeeRow);
    } else {
      setEmp(null);
      onChange(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        style={inputStyle}
        placeholder="Enter Employee ID (e.g. EMP-2847)"
        value={id}
        onChange={(e) => setId(e.target.value)}
        onBlur={lookup}
      />
      {loading && (
        <div style={{ fontSize: 11, color: "#6B6B76" }}>Looking up…</div>
      )}
      {emp && (
        <div
          className="rounded-md flex items-center gap-2.5"
          style={{ padding: "10px 12px", border: "1px solid #EAEAEC", background: "#F7F8FA" }}
        >
          <span
            className="inline-flex items-center justify-center rounded-full font-medium"
            style={{ width: 28, height: 28, background: "#EEF4FB", color: "#3F3F46", fontSize: 11 }}
          >
            <User size={13} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>{emp.name}</div>
            <div style={{ fontSize: 11.5, color: "#6B6B76" }}>
              {emp.designation ?? "—"} · {emp.department ?? "—"} · {emp.employee_id}
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1 rounded-full font-medium"
            style={{ padding: "2px 8px", fontSize: 11, background: "#EEF4FB", color: "#27272A", border: "1px solid #BFDBFE" }}
          >
            <Sparkles size={11} /> Auto-filled
          </span>
        </div>
      )}
    </div>
  );
}

/** "Option to add more": an option of the requester's own. */
function AddOther({ onAdd }: { onAdd: (v: string) => void }) {
  const [text, setText] = useState("");
  const add = () => { const v = text.trim(); if (v) { onAdd(v); setText(""); } };
  return (
    <div className="flex items-center gap-2" style={{ maxWidth: 320 }}>
      <input
        style={{ ...inputStyle, padding: "5px 8px", fontSize: 12.5 }}
        placeholder="Add another"
        aria-label="Add another option"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
      />
      <button type="button" onClick={add}
        style={{ padding: "5px 10px", fontSize: 12.5, border: "1px solid #EAEAEC", borderRadius: 6, background: "#fff", cursor: "pointer" }}>
        Add
      </button>
    </div>
  );
}

type TeamMember = { employee_id: string; name: string; designation: string | null; away_until: string | null };

/**
 * A reviewer, chosen from a team. "Absent reviewer (on leave in system)
 * to be unavailable in the list": somebody delegating their approvals
 * today is shown, greyed, and cannot be chosen.
 */
function ReviewerInput({ team, ccTeam, value, onChange }: { team?: string; ccTeam: boolean; value: string; onChange: (v: unknown) => void }) {
  const [people, setPeople] = useState<TeamMember[] | null>(null);
  useEffect(() => {
    if (!team) { setPeople([]); return; }
    let alive = true;
    (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const [{ data: emps }, { data: away }] = await Promise.all([
        db.from("employees").select("employee_id, name, designation").eq("department", team).eq("active", true).order("name"),
        db.from("delegation_rules").select("delegator_id, end_date").lte("start_date", today).gte("end_date", today),
      ]);
      if (!alive) return;
      const until = new Map(((away ?? []) as { delegator_id: string; end_date: string }[]).map((a) => [a.delegator_id, a.end_date]));
      setPeople(((emps ?? []) as Omit<TeamMember, "away_until">[]).map((e) => ({ ...e, away_until: until.get(e.employee_id) ?? null })));
    })();
    return () => { alive = false; };
  }, [team]);

  if (!team) return <span style={{ fontSize: 12, color: "#9A9AA3", fontStyle: "italic" }}>No team configured</span>;
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={`Reviewer from ${team}`}>
        {(people ?? []).map((p) => {
          const away = !!p.away_until;
          const on = value === p.employee_id;
          return (
            <label key={p.employee_id} className="flex items-center gap-2.5 rounded-md"
              data-reviewer={p.employee_id}
              style={{ padding: "8px 10px", border: `1px solid ${on ? "#D8E6F5" : "#EAEAEC"}`, background: on ? "#EEF4FB" : away ? "#F7F8FA" : "#fff",
                       cursor: away ? "not-allowed" : "pointer", opacity: away ? 0.6 : 1 }}>
              <input type="radio" name={`reviewer-${team}`} checked={on} disabled={away}
                onChange={() => onChange(p.employee_id)} style={{ accentColor: "var(--color-brand-500)" }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{p.name}</span>
                <span style={{ fontSize: 12, color: "#6B6B76" }}> · {p.designation ?? "—"}</span>
              </span>
              {away && (
                <span className="rounded-full" style={{ padding: "1px 8px", fontSize: 11, background: "#FFF6E8", color: "#B45E09", border: "1px solid #FAC38D" }}>
                  On leave until {dm(p.away_until!)}
                </span>
              )}
            </label>
          );
        })}
        {people === null && <span style={{ fontSize: 12, color: "#9A9AA3" }}>Loading {team}…</span>}
        {people?.length === 0 && <span style={{ fontSize: 12, color: "#9A9AA3" }}>Nobody in {team}.</span>}
      </div>
      {ccTeam && (
        <span style={{ fontSize: 11.5, color: "#6B6B76" }}>Everyone in {team} is copied on the request.</span>
      )}
    </div>
  );
}
