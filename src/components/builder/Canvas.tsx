import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  Calendar,
  CalendarRange,
  ChevronDown,
  Copy,
  FileUp,
  GripVertical,
  Link2,
  Mail,
  Pen,
  Phone,
  Plus,
  Star,
  User,
  X,
  Zap,
} from "lucide-react";
import { PALETTE, isEmbedded, isSmart, isLayout, isPermission } from "./palette";
import type { FieldKind, PlacedField } from "./types";

function iconForKind(kind: FieldKind) {
  for (const sec of PALETTE) {
    const found = sec.items.find((i) => i.kind === kind);
    if (found) return found.Icon;
  }
  return null;
}

function isAccent(kind: FieldKind) {
  return isSmart(kind) || isEmbedded(kind);
}

function Chip({
  children,
  color = "brand",
  icon: Icon,
}: {
  children: React.ReactNode;
  color?: "brand" | "blue" | "amber" | "zinc";
  icon?: React.ComponentType<{ size?: number }>;
}) {
  const palettes: Record<string, { bg: string; fg: string; bd: string }> = {
    brand: { bg: "#EEF1FD", fg: "#3A4FC0", bd: "#9EACEF" },
    blue: { bg: "#EFF6FF", fg: "#1D4ED8", bd: "#BFDBFE" },
    amber: { bg: "#FFFBEB", fg: "#B45309", bd: "#FDE68A" },
    zinc: { bg: "#F0F3F7", fg: "#4A5668", bd: "#E3E8EF" },
  };
  const p = palettes[color];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full font-medium"
      style={{
        padding: "2px 8px",
        fontSize: 11,
        background: p.bg,
        color: p.fg,
        border: `1px solid ${p.bd}`,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
      }}
    >
      {Icon && <Icon size={11} />}
      {children}
    </span>
  );
}

function SectionHeaderCard({
  field,
  selected,
  onSelect,
  onDelete,
  onDuplicate,
}: {
  field: PlacedField;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        cursor: "pointer",
        position: "relative",
        paddingLeft: 20,
      }}
      onClick={onSelect}
    >
      <div
        {...attributes}
        {...listeners}
        className="absolute cursor-grab"
        style={{ left: -2, top: "50%", transform: "translateY(-50%)", color: "#DCDCE0", touchAction: "none" }}
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical size={14} />
      </div>
      <div
        className="flex items-center gap-3 rounded-lg"
        style={{
          padding: "10px 14px",
          border: `1px solid ${selected ? "var(--color-brand-500)" : "#E3E8EF"}`,
          background: selected ? "#F5F7FF" : "#FBFCFD",
          boxShadow: selected ? "0 0 0 3px rgba(79,70,229,0.08)" : undefined,
        }}
      >
        <div style={{ flex: 1, height: 1, background: "#DCDCE0" }} />
        <span style={{ fontSize: 12, fontWeight: 500, color: "#3F3F46", letterSpacing: "0.08em", textTransform: "uppercase", whiteSpace: "nowrap" }}>
          {field.label}
        </span>
        <div style={{ flex: 1, height: 1, background: "#CFD7E2" }} />
        <button
          onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
          title="Duplicate"
          className="inline-flex items-center justify-center rounded cursor-pointer"
          style={{ width: 24, height: 24, color: "#9A9AA3", background: "transparent", border: "none" }}
        >
          <Copy size={13} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          title="Delete"
          className="inline-flex items-center justify-center rounded cursor-pointer"
          style={{ width: 24, height: 24, color: "#9A9AA3", background: "transparent", border: "none" }}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

function PlacedCard({
  field,
  selected,
  onSelect,
  onDelete,
  onDuplicate,
}: {
  field: PlacedField;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  if (isLayout(field.kind)) {
    return (
      <SectionHeaderCard
        field={field}
        selected={selected}
        onSelect={onSelect}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
      />
    );
  }

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field.id,
  });

  const Icon = iconForKind(field.kind);
  const accent = isAccent(field.kind);
  const linked = isEmbedded(field.kind);
  const smart = isSmart(field.kind);
  const isMoney = field.kind === "money";

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    background: "#FFFFFF",
    border: selected ? "1.5px solid #6476F2" : `1px solid ${accent ? "#D3DAF7" : "#E3E8EF"}`,
    borderRadius: 12,
    padding: "14px 14px 16px",
    boxShadow: selected ? "0 0 0 3px rgba(100,118,242,0.12)" : "0 1px 2px rgba(30,45,70,0.04)",
    cursor: "pointer",
    position: "relative",
  };

  return (
    <div ref={setNodeRef} style={style} onClick={onSelect} className="placed-field">
      <div className="flex items-center flex-wrap" style={{ gap: 10, marginBottom: 12 }}>
        <span
          {...attributes}
          {...listeners}
          className="cursor-grab inline-flex"
          aria-label="Drag to move"
          style={{ color: "#B9B9C0", touchAction: "none" }}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical size={15} />
        </span>
        {Icon && (
          <span
            className="inline-flex items-center justify-center shrink-0"
            style={{ width: 26, height: 26, borderRadius: 7, background: accent ? "#EFF3F9" : "#F3F5F8", color: accent ? "#3F6399" : "#3F3F46" }}
          >
            <Icon size={13} />
          </span>
        )}
        <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>
          {field.label}
          {field.required && <span style={{ color: "#B4372D", marginLeft: 3 }}>*</span>}
        </span>
        {smart && <Chip color="brand" icon={Zap}>Smart</Chip>}
        {linked && <Chip color="brand" icon={Link2}>Embedded</Chip>}

        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
            title="Duplicate field"
            aria-label="Duplicate field"
            className="inline-flex items-center justify-center cursor-pointer hover:bg-zinc-50"
            style={{ width: 28, height: 28, borderRadius: 7, color: "#9A9AA3", background: "transparent", border: "none" }}
          >
            <Copy size={13} />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            title="Delete field"
            aria-label="Remove field"
            className="inline-flex items-center justify-center cursor-pointer hover:bg-zinc-50"
            style={{ width: 28, height: 28, borderRadius: 7, color: "#9A9AA3", background: "transparent", border: "none" }}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {isMoney && (
        <div
          className="mb-3 flex items-start gap-2 rounded-md"
          style={{ padding: "8px 10px", background: "#FFFBEB", border: "1px solid #FDE68A" }}
        >
          <AlertTriangle size={13} style={{ color: "#B45309", marginTop: 1 }} />
          <div style={{ fontSize: 11.5, color: "#92400E", lineHeight: 1.45 }}>
            <strong>Slab routing active</strong> — Finance approver auto-added based on amount.
          </div>
        </div>
      )}

      {renderPreview(field)}

      {field.helper && (
        <div className="mt-2" style={{ fontSize: 11, color: "#6B6B76" }}>
          {field.helper}
        </div>
      )}
    </div>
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
};

function renderPreview(field: PlacedField) {
  const k = field.kind;

  if (k === "text") {
    return <input style={inputStyle} placeholder={field.placeholder || "Enter value…"} readOnly />;
  }
  if (k === "email") {
    return (
      <div style={{ position: "relative" }}>
        <input style={{ ...inputStyle, paddingLeft: 34 }} placeholder={field.placeholder || "name@example.com"} readOnly />
        <Mail size={13} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
      </div>
    );
  }
  if (k === "phone") {
    return (
      <div style={{ position: "relative" }}>
        <input style={{ ...inputStyle, paddingLeft: 34 }} placeholder={field.placeholder || "+880 1X-XXXXXXXX"} readOnly />
        <Phone size={13} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
      </div>
    );
  }
  if (k === "number" || k === "money") {
    return (
      <input
        style={inputStyle}
        placeholder={field.placeholder || (k === "money" ? "0.00" : "0")}
        readOnly
      />
    );
  }
  if (k === "textarea") {
    return (
      <div style={{ ...inputStyle, minHeight: 72, color: "#9A9AA3", fontStyle: "italic" }}>
        {field.placeholder || "Brief description…"}
      </div>
    );
  }
  if (k === "date") {
    return (
      <div style={{ ...inputStyle, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ color: "#9A9AA3" }}>YYYY-MM-DD</span>
        <Calendar size={13} style={{ color: "#9A9AA3" }} />
      </div>
    );
  }
  if (k === "daterange") {
    return (
      <div style={{ ...inputStyle, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ color: "#9A9AA3" }}>From → To</span>
        <CalendarRange size={13} style={{ color: "#9A9AA3" }} />
      </div>
    );
  }
  if (k === "select" || k === "dept") {
    const opts = field.options || [];
    return (
      <>
        <div style={{ ...inputStyle, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ color: opts[0] ? "#0F0F12" : "#9A9AA3" }}>{opts[0] || "Select…"}</span>
          <ChevronDown size={13} style={{ color: "#9A9AA3" }} />
        </div>
        {opts.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {opts.slice(0, 5).map((o, i) => (
              <span
                key={o + i}
                style={{
                  fontSize: 11,
                  padding: "2px 8px",
                  borderRadius: 9999,
                  background: i === 0 ? "#EFF3F9" : "#F2F4F7",
                  color: i === 0 ? "#3F6399" : "#6B6B76",
                  border: `1px solid ${i === 0 ? "#DCE5F2" : "#EAEAEC"}`,
                }}
              >
                {o}
              </span>
            ))}
            {opts.length > 5 && (
              <span style={{ fontSize: 11, color: "#9A9AA3" }}>+{opts.length - 5} more</span>
            )}
          </div>
        )}
      </>
    );
  }
  if (k === "multi_select") {
    const opts = field.options || ["Option A", "Option B", "Option C"];
    return (
      <div className="flex flex-col gap-2">
        {opts.slice(0, 4).map((o, i) => (
          <label key={o + i} className="flex items-center gap-2" style={{ fontSize: 12.5, color: "#27272A", cursor: "default" }}>
            <input type="checkbox" disabled defaultChecked={i === 0} readOnly style={{ accentColor: "var(--color-brand-500)" }} />
            {o}
          </label>
        ))}
        {opts.length > 4 && <span style={{ fontSize: 11, color: "#9A9AA3" }}>+{opts.length - 4} more options</span>}
      </div>
    );
  }
  if (k === "rating") {
    const maxStars = field.validation?.maxStars ?? 5;
    return (
      <div className="flex items-center gap-1">
        {Array.from({ length: maxStars }).map((_, i) => (
          <Star
            key={i}
            size={20}
            style={{ color: i < 3 ? "#F59E0B" : "#DCDCE0" }}
            fill={i < 3 ? "#F59E0B" : "none"}
          />
        ))}
        <span style={{ fontSize: 11, color: "#9A9AA3", marginLeft: 6 }}>3 / {maxStars}</span>
      </div>
    );
  }
  if (k === "checkbox") {
    return (
      <label className="flex items-center gap-2" style={{ fontSize: 13, color: "#27272A", cursor: "default" }}>
        <input type="checkbox" disabled readOnly style={{ accentColor: "var(--color-brand-500)" }} />
        <span>{field.placeholder || "I confirm the above"}</span>
      </label>
    );
  }
  if (k === "file") {
    return (
      <div
        className="flex items-center gap-3 rounded-lg"
        style={{ padding: "14px", border: "1px dashed #DCDCE0", background: "#F7F8FA" }}
      >
        <span
          className="inline-flex items-center justify-center rounded-md"
          style={{ width: 32, height: 32, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46" }}
        >
          <FileUp size={15} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>Drag &amp; drop or click to upload</div>
          <div style={{ fontSize: 11.5, color: "#6B6B76", marginTop: 2 }}>
            {field.helper || "Accepts PDF, DOCX · max 4 MB"}
          </div>
        </div>
      </div>
    );
  }
  if (k === "employee") {
    return (
      <div
        className="rounded-md flex items-center gap-2.5"
        style={{ padding: "10px 12px", border: "1px solid #EAEAEC", background: "#F7F8FA" }}
      >
        <span
          className="inline-flex items-center justify-center rounded-full"
          style={{ width: 28, height: 28, background: "#EFF3F9", color: "#3F6399" }}
        >
          <User size={13} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>Employee lookup</div>
          <div style={{ fontSize: 11.5, color: "#6B6B76" }}>Type Employee ID to auto-fill</div>
        </div>
        <Chip color="blue" icon={Zap}>LDAP</Chip>
      </div>
    );
  }
  if (k === "signature") {
    return (
      <div
        className="rounded-md flex items-center justify-center gap-2"
        style={{ padding: "20px", border: "1px dashed #DCDCE0", background: "#F7F8FA", color: "#9A9AA3", fontSize: 12 }}
      >
        <Pen size={13} />
        <span>Type to sign</span>
      </div>
    );
  }
  if (k.startsWith("gen_")) {
    return (
      <div
        className="rounded-md"
        style={{ padding: "10px 12px", background: "#F7F8FA", border: "1px solid #EAEAEC", fontSize: 12.5, color: "#6B6B76", fontStyle: "italic" }}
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
      <div className="rounded-lg" style={{ padding: "12px 14px", border: "1px dashed #DCE5F2", background: "#F4F7FB" }}>
        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex items-center justify-center rounded-md"
            style={{ width: 28, height: 28, background: "#fff", border: "1px solid #DCE5F2", color: "#3F6399" }}
          >
            <Link2 size={13} />
          </span>
          <div>
            <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{labels[k]}</div>
            <div style={{ fontSize: 11.5, color: "#6B6B76" }}>Auto-creates a linked submission on save</div>
          </div>
        </div>
      </div>
    );
  }
  // permissions
  return (
    <div className="rounded-md font-mono" style={{ padding: "10px 12px", background: "#F7F8FA", border: "1px solid #EAEAEC", fontSize: 12, color: "#3F3F46" }}>
      {k === "perm_visibility" ? "show_if: <condition>" : k === "perm_edit" ? "editable_by: <role>" : "required_if: <condition>"}
    </div>
  );
}

export function Canvas({
  fields,
  selectedId,
  onSelect,
  onDelete,
  onDuplicate,
}: {
  fields: PlacedField[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "canvas-dropzone" });

  const dataFields = fields.filter((f) => !isPermission(f.kind) && !isLayout(f.kind));
  const smartCount = dataFields.filter((f) => isSmart(f.kind)).length;
  const embeddedCount = dataFields.filter((f) => isEmbedded(f.kind)).length;
  const basicCount = dataFields.length - smartCount - embeddedCount;
  const layoutCount = fields.filter((f) => isLayout(f.kind)).length;

  return (
    <section aria-label="Form canvas" className="scroll-thin flex-1 overflow-auto" style={{ minWidth: 0, padding: "0 2px 40px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        {/* Stats bar */}
        <div className="flex items-center flex-wrap" style={{ gap: 8, marginBottom: 10, padding: "0 2px" }}>
          <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
            {dataFields.length} field{dataFields.length !== 1 ? "s" : ""}
          </span>
          {dataFields.length > 0 && (
            <>
              <span style={{ color: "#EAEAEC" }}>·</span>
              {basicCount > 0 && (
                <span style={{ fontSize: 10.5, padding: "1px 7px", borderRadius: 9999, background: "#F2F4F7", color: "#3F3F46", border: "1px solid #EAEAEC" }}>
                  Basic: {basicCount}
                </span>
              )}
              {smartCount > 0 && (
                <span style={{ fontSize: 10.5, padding: "1px 7px", borderRadius: 9999, background: "#EFF3F9", color: "#3F6399", border: "1px solid #A9BEDD" }}>
                  Smart: {smartCount}
                </span>
              )}
              {embeddedCount > 0 && (
                <span style={{ fontSize: 10.5, padding: "1px 7px", borderRadius: 9999, background: "#F4F7FB", color: "#3F6399", border: "1px solid #DCE5F2" }}>
                  Embedded: {embeddedCount}
                </span>
              )}
              {layoutCount > 0 && (
                <span style={{ fontSize: 10.5, padding: "1px 7px", borderRadius: 9999, background: "#F2F4F7", color: "#6B6B76", border: "1px solid #EAEAEC" }}>
                  Sections: {layoutCount}
                </span>
              )}
            </>
          )}
          <span style={{ marginLeft: "auto", fontSize: 12, color: "#9A9AA3" }}>Click a field in the library to add it, or drag it into place</span>
        </div>

        <div ref={setNodeRef} className="flex flex-col" style={{ gap: 10 }}>
          <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
            {fields.map((f) => (
              <PlacedCard
                key={f.id}
                field={f}
                selected={selectedId === f.id}
                onSelect={() => onSelect(f.id)}
                onDelete={() => onDelete(f.id)}
                onDuplicate={() => onDuplicate(f.id)}
              />
            ))}
          </SortableContext>

          <div
            className="flex items-center justify-center gap-2"
            style={{
              marginTop: 4,
              padding: "20px 14px",
              borderRadius: 12,
              border: `1.5px dashed ${isOver ? "#7A9AC8" : "#D9D9DE"}`,
              background: isOver ? "#F4F7FB" : "#F7F8FA",
              color: isOver ? "#3F6399" : "#8A94A3",
              fontSize: 13,
              transition: "all 120ms",
            }}
          >
            <Plus size={14} />
            {fields.length === 0 ? "Drag a field here to begin" : "Drop field here"}
          </div>
        </div>
      </div>
    </section>
  );
}
