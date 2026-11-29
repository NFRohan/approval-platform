// =====================================================================
// One answer, shown the way people read it: Yes with a tick, numbers
// with separators, dates written the house way, lists as pills, a
// person by name. Shared by the approver's card and the request page.
// =====================================================================

import type { ReactNode } from "react";
import { fmtDate as fmtDateLib } from "@/lib/dates";

function fmtDate(iso?: string | null) {
  return fmtDateLib(iso);
}

export function formatValue(raw: string | null): ReactNode {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return <span style={{ color: "#8A94A3" }}>—</span>;
  }

  // Boolean-like strings
  if (raw === "true" || raw === "Yes") {
    return (
      <span
        className="inline-flex items-center gap-1 font-medium"
        style={{ color: "#16A34A", fontSize: 13 }}
      >
        <span style={{ fontSize: 15 }}>✓</span> Yes
      </span>
    );
  }
  if (raw === "false" || raw === "No") {
    return <span style={{ color: "#8A94A3" }}>No</span>;
  }

  // Try JSON
  try {
    const parsed = JSON.parse(raw);

    // "6000" parses as a number, so it never reached the catch below
    // that adds thousand separators.
    // An identifier that happens to be all digits — a bank account, a phone
    // number, anything led by 0 — stays exactly as typed.
    if (typeof parsed === "number") {
      const digits = raw.trim().replace(/\..*$/, "");
      if (digits.length > 10 || /^0\d/.test(digits)) return raw.trim();
      return parsed.toLocaleString("en-US", { maximumFractionDigits: 4 });
    }

    // Array → pill badges
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return <span style={{ color: "#8A94A3" }}>—</span>;
      return (
        <div className="flex flex-wrap gap-1">
          {parsed.map((item, i) => (
            <span
              key={i}
              style={{
                padding: "2px 9px",
                fontSize: 11.5,
                borderRadius: 9999,
                background: "#F0F3F7",
                color: "#344050",
                border: "1px solid #E3E8EF",
              }}
            >
              {String(item)}
            </span>
          ))}
        </div>
      );
    }

    // Employee object
    if (parsed.employee_id && parsed.name) {
      return (
        <span>
          <span style={{ fontWeight: 500, color: "#1B2230" }}>{parsed.name}</span>
          <span style={{ color: "#5D6878", marginLeft: 6 }}>
            {parsed.employee_id}
            {parsed.designation ? ` · ${parsed.designation}` : ""}
            {parsed.department ? ` · ${parsed.department}` : ""}
          </span>
        </span>
      );
    }

    // Date range
    if (parsed.from && parsed.to) {
      return `${fmtDate(parsed.from)} – ${fmtDate(parsed.to)}`;
    }

    return raw;
  } catch {
    // A date answer, written the one way dates are written here.
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return fmtDateLib(raw.trim());
    // Pure number → add thousand separators
    if (/^\d+(\.\d+)?$/.test(raw.trim())) {
      const n = parseFloat(raw);
      return n.toLocaleString("en-US");
    }
    return raw;
  }
}
