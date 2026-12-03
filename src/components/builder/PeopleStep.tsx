import { SlabBreakdown } from "./SlabTable";
import { useEffect, useState } from "react";
import { DollarSign, Lock, Plus, X } from "lucide-react";
import { db } from "@/lib/db";

export type AutoEntry = {
  id: string;
  name: string;
  designation: string;
  reason: string;
  displayReason?: string;
  deadlineDays?: number;
  /** Null when the entry is a role resolved at submission, such as the line manager. */
  user_id: string | null;
  slab?: boolean;
};

export type ManualEntry = {
  id: string;
  user_id: string;
  name: string;
  designation: string;
  deadlineDays: number;
};

type EmployeeOption = {
  employee_id: string;
  name: string;
  designation: string | null;
};

type Props = {
  /** Roles that may be added by hand as well as people, as "role:<role>". */
  manualRoles?: { value: string; label: string }[];
  title: string;
  subtitle: string;
  autoEntries: AutoEntry[];
  showDeadline: boolean;
  manual: ManualEntry[];
  onManualChange: (next: ManualEntry[]) => void;
  formTemplateId?: string | null;
  /**
   * Shown instead of the plain list of people added by hand. The
   * approvers step puts its stage editor here: approvers there can be
   * asked at the same time, by role, and on conditions.
   */
  manualSlot?: React.ReactNode;
  /** Below the lists, inside the same scrolling column (the notifications step's "When each is told"). */
  footer?: React.ReactNode;
};


export function PeopleStep({
  title,
  subtitle,
  autoEntries,
  showDeadline,
  manual,
  onManualChange,
  formTemplateId,
  manualSlot,
  manualRoles,
  footer,
}: Props) {
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);

  useEffect(() => {
    (async () => {
      const { data } = await db
        .from("employees")
        .select("employee_id, name, designation")
        .order("name");
      setEmployees(data ?? []);
    })();
  }, []);

  function addRow() {
    const first = employees[0];
    onManualChange([
      ...manual,
      {
        id: crypto.randomUUID(),
        user_id: first?.employee_id ?? "",
        name: first?.name ?? "",
        designation: first?.designation ?? "",
        deadlineDays: 7,
      },
    ]);
  }

  function updateRow(id: string, patch: Partial<ManualEntry>) {
    onManualChange(manual.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  function removeRow(id: string) {
    onManualChange(manual.filter((m) => m.id !== id));
  }

  return (
    <div className="scroll-thin flex-1 overflow-y-auto" style={{ padding: "4px 0 32px" }}>
      <div className="mx-auto" style={{ maxWidth: 880 }}>
        <div className="mb-4" style={{ padding: "0 2px" }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>
            {title}
          </h2>
          <p style={{ fontSize: 13.5, color: "#6B6B76", marginTop: 4 }}>{subtitle}</p>
        </div>

        {/* Auto-added section */}
        <section className="mb-4 bg-white" style={{ border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" }}>
          <div
            className="flex items-center gap-2"
            style={{ padding: "13px 18px", borderBottom: "1px solid #EEF0F4" }}
          >
            <Lock size={13} style={{ color: "#9A9AA3" }} />
            <span style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>Auto-added</span>
            <span style={{ fontSize: 12.5, color: "#8A94A3" }}>
              From form fields &amp; defaults · cannot be removed
            </span>
          </div>

          <div>
            {autoEntries.map((e, i) => (
              <div
                key={e.id}
                style={{ borderTop: i === 0 ? "none" : "1px solid #F2F4F7", padding: "14px 16px" }}
              >
                <div className="flex items-center gap-3">
                  <Avatar name={e.name} slab={e.slab} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate" style={{ fontSize: 13.5, color: "#0F0F12" }}>
                        {e.name}
                      </span>
                      <span style={{ fontSize: 12, color: "#6B6B76" }}>· {e.designation}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span
                        className="inline-flex items-center rounded-full font-medium"
                        style={{ padding: "0 8px", lineHeight: "20px", borderRadius: 6, fontSize: 12, background: "#EFF3F9", color: "#3F6399" }}
                      >
                        Auto
                      </span>
                      {e.slab ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full font-medium"
                          style={{ padding: "2px 8px", fontSize: 10.5, background: "#FFFBEB", color: "#B45309", border: "1px solid #FDE68A" }}
                        >
                          <DollarSign size={10} /> Slab routing
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center rounded-full"
                          style={{ padding: "2px 8px", fontSize: 11, background: "#F2F4F7", color: "#3F3F46", border: "1px solid #EAEAEC" }}
                        >
                          {e.displayReason ?? e.reason}
                        </span>
                      )}
                    </div>
                  </div>
                  {showDeadline && (
                    <div className="flex items-center gap-1.5" style={{ fontSize: 12, color: "#3F3F46" }}>
                      <span style={{ color: "#9A9AA3" }}>Target:</span>
                      <span className="font-medium">{e.deadlineDays ?? 7} days</span>
                    </div>
                  )}
                  <Lock size={13} style={{ color: "#DCDCE0" }} />
                </div>

                {e.slab && <SlabBreakdown formTemplateId={formTemplateId} />}
              </div>
            ))}
          </div>
          {showDeadline && (
            <div
              style={{ padding: "8px 16px 12px", fontSize: 11, color: "#9A9AA3", lineHeight: 1.5 }}
            >
              Targets count working days. The approver is warned a day before; past the
              target the request is marked overdue, goes to the top of their queue, and two
              working days later goes to their line manager. Nothing is reassigned or
              approved automatically.
            </div>
          )}
        </section>

        {/* Manual section — or whatever the page puts in its place */}
        {manualSlot ?? (
        <section className="bg-white" style={{ border: "1px solid #EAEAEC", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" }}>
          <div
            className="flex items-center justify-between"
            style={{ padding: "12px 16px", background: "#F7F8FA", borderBottom: "1px solid #EAEAEC" }}
          >
            <span className="font-medium" style={{ fontSize: 12.5, color: "#27272A" }}>
              Additional {showDeadline ? "approvers" : "people to notify"}
            </span>
            <button
              onClick={addRow}
              className="inline-flex items-center gap-1.5 rounded-md cursor-pointer bg-white"
              style={{ padding: "5px 10px", fontSize: 12, fontWeight: 500, color: "#27272A", border: "1px solid #EAEAEC" }}
            >
              <Plus size={12} /> {showDeadline ? "Add Approver" : "Add Person"}
            </button>
          </div>

          {manual.length === 0 ? (
            <div className="text-center" style={{ padding: "28px 16px", fontSize: 12.5, color: "#8A94A3" }}>
              No additional {showDeadline ? "approvers" : "people"} added yet.
            </div>
          ) : (
            <div>
              {manual.map((m, i) => (
                <div
                  key={m.id}
                  className="flex items-center gap-3"
                  style={{ padding: "12px 16px", borderTop: i === 0 ? "none" : "1px solid #F2F4F7" }}
                >
                  <select
                    value={m.user_id}
                    onChange={(e) => {
                      let v = e.target.value;
                      // An outside or distribution address is typed in.
                      if (v === "role:team:email:") {
                        const addr = window.prompt("The email address to tell (a distribution list, or somebody outside):")?.trim().toLowerCase();
                        if (!addr || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return;
                        v = `role:team:email:${addr}`;
                        updateRow(m.id, { user_id: v, name: `Email ${addr}`, designation: "An address, told by email" });
                        return;
                      }
                      const role = manualRoles?.find((r) => `role:${r.value}` === v);
                      const emp = employees.find((x) => x.employee_id === v);
                      updateRow(m.id, { user_id: v, name: role?.label ?? emp?.name ?? "", designation: role ? "A role, found when it happens" : emp?.designation ?? "" });
                    }}
                    aria-label="Who"
                    className="flex-1 rounded-md bg-white"
                    style={{ padding: "7px 10px", fontSize: 13, border: "1px solid #EAEAEC", color: "#0F0F12", outline: "none", minWidth: 0, width: "100%", textOverflow: "ellipsis" }}
                  >
                    {manualRoles && manualRoles.length > 0 ? (
                      <>
                        <optgroup label="Roles">
                          {manualRoles.map((r) => <option key={r.value} value={`role:${r.value}`}>{r.label}</option>)}
                        </optgroup>
                        <optgroup label="People">
                          {employees.map((emp) => (
                            <option key={emp.employee_id} value={emp.employee_id}>
                              {emp.name} — {emp.designation}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : employees.map((emp) => (
                      <option key={emp.employee_id} value={emp.employee_id}>
                        {emp.name} — {emp.designation}
                      </option>
                    ))}
                  </select>
                  {showDeadline && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={m.deadlineDays}
                        onChange={(e) => updateRow(m.id, { deadlineDays: Math.max(1, Number(e.target.value) || 1) })}
                        className="rounded-md bg-white"
                        style={{ width: 64, padding: "7px 10px", fontSize: 13, border: "1px solid #EAEAEC", textAlign: "center", outline: "none" }}
                      />
                      <span style={{ fontSize: 12, color: "#6B6B76" }}>days</span>
                    </div>
                  )}
                  <button
                    onClick={() => removeRow(m.id)}
                    className="rounded-md cursor-pointer"
                    style={{ padding: 6, color: "#6B6B76", border: "1px solid #EAEAEC", background: "#fff" }}
                    aria-label="Remove"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        )}
        {footer}
      </div>
    </div>
  );
}

function Avatar({ name, slab }: { name: string; slab?: boolean }) {
  const initials = slab
    ? "₺"
    : name.split(" ").map((s) => s[0]).slice(0, 2).join("");
  return (
    <span
      className="inline-flex items-center justify-center rounded-full font-medium shrink-0"
      style={{
        width: 32,
        height: 32,
        fontSize: slab ? 14 : 11.5,
        background: slab ? "#FFFBEB" : "#F2F4F7",
        color: slab ? "#B45309" : "#3F3F46",
        border: `1px solid ${slab ? "#FDE68A" : "#E3E8EF"}`,
      }}
    >
      {initials}
    </span>
  );
}
