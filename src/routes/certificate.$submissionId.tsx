import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { Printer, ArrowLeft } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { db } from "@/lib/db";
import { organisationName } from "@/lib/org-fn";
import { fmtDate as fmtDateLib } from "@/lib/dates";

export const Route = createFileRoute("/certificate/$submissionId")({
  head: () => ({
    meta: [{ title: "Clearance Certificate · Admin Services Portal" }],
  }),
  component: CertificatePage,
});

type ApprovalRow = {
  id: string;
  approver_user_id: string | null;
  status: string | null;
  acted_at: string | null;
  stage_label?: string | null;
  lane_label?: string | null;
  signature?: string | null;
};

type EmployeeRow = {
  employee_id: string;
  name: string;
  designation: string | null;
  department: string | null;
};

type SubmissionValue = {
  field_name: string;
  value: string | null;
};

function fmtDate(iso?: string | null) {
  return fmtDateLib(iso);
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function CertificatePage() {
  const { submissionId } = Route.useParams();

  const [submitter, setSubmitter] = useState<EmployeeRow | null>(null);
  const [formName, setFormName] = useState("");
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [employees, setEmployees] = useState<Record<string, EmployeeRow>>({});
  const [department, setDepartment] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [org, setOrg] = useState("");
  // Only a clearance — departments ticking checklists — has a certificate.
  const [isClearance, setIsClearance] = useState(true);
  const [missing, setMissing] = useState(false);
  const [unfinished, setUnfinished] = useState(false);

  const [refNumber, setRefNumber] = useState<string | null>(null);
  const refCode = refNumber ?? `AMS-${submissionId.slice(0, 8).toUpperCase()}`;
  const verifyUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/status/${submissionId}`;

  const load = useCallback(async () => {
    const { data: sub } = await db
      .from("form_submissions")
      .select("submitted_by, submitted_at, form_template_id, ref_number, status")
      .eq("id", submissionId)
      .maybeSingle();
    // Not there, or not one this person may see — the same answer either way.
    if (!sub) { setMissing(true); setLoading(false); return; }
    // Issued only once every department has cleared it.
    setUnfinished((sub as { status?: string }).status !== "completed");
    setRefNumber((sub as { ref_number?: string | null } | null)?.ref_number ?? null);

    if (sub?.form_template_id) {
      const { data: tpl } = await db
        .from("form_templates")
        .select("name")
        .eq("id", sub.form_template_id)
        .maybeSingle();
      if (tpl?.name) setFormName(tpl.name);
      const { count } = await db.from("checklist_items").select("id", { count: "exact", head: true }).eq("form_template_id", sub.form_template_id);
      setIsClearance((count ?? 0) > 0);
    }
    void organisationName().then(setOrg).catch(() => setOrg("Admin Services Portal"));
    setSubmittedAt(sub?.submitted_at ?? null);

    if (sub?.submitted_by) {
      const { data: emp } = await db
        .from("employees")
        .select("employee_id, name, designation, department")
        .eq("employee_id", sub.submitted_by)
        .maybeSingle();
      setSubmitter(emp as EmployeeRow | null);
    }

    // Grab department from submission values
    const { data: vals } = await db
      .from("submission_values")
      .select("field_name, value")
      .eq("submission_id", submissionId);
    const deptVal = (vals as SubmissionValue[] | null)?.find(
      (v) => v.field_name.toLowerCase().includes("department"),
    );
    if (deptVal?.value) setDepartment(deptVal.value);

    const { data: appr } = await db
      .from("approval_requests")
      .select("id, approver_user_id, status, acted_at, stage_label, lane_label, signature")
      .eq("submission_id", submissionId)
      .eq("status", "approved")
      .order("acted_at", { ascending: true });
    const list = (appr as ApprovalRow[] | null) ?? [];
    setApprovals(list);

    const ids = Array.from(new Set(list.map((r) => r.approver_user_id).filter(Boolean) as string[]));
    if (ids.length) {
      const { data: emps } = await db
        .from("employees")
        .select("employee_id, name, designation, department")
        .in("employee_id", ids);
      const map: Record<string, EmployeeRow> = {};
      (emps as EmployeeRow[] | null)?.forEach((e) => { map[e.employee_id] = e; });
      setEmployees(map);
    }

    setLoading(false);
  }, [submissionId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-sm" style={{ color: "#6B6B76" }}>
        Loading certificate…
      </div>
    );
  }

  if (missing) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ padding: 24 }}>
        <div className="text-center" style={{ maxWidth: 420 }}>
          <div style={{ fontSize: 16, fontWeight: 500, color: "#0F0F12" }}>Certificate not found</div>
          <p style={{ fontSize: 13.5, color: "#6B6B76", lineHeight: 1.55 }}>
            There is no request with that reference that you can open.
          </p>
          <Link to="/submissions" className="rounded-md text-sm font-medium inline-block mt-3" style={{ padding: "8px 14px", border: "1px solid #EAEAEC", color: "#27272A" }}>My submissions</Link>
        </div>
      </div>
    );
  }

  if (isClearance && unfinished) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ padding: 24 }}>
        <div className="text-center" style={{ maxWidth: 420 }}>
          <div style={{ fontSize: 16, fontWeight: 500, color: "#0F0F12" }}>Not cleared yet</div>
          <p style={{ fontSize: 13.5, color: "#6B6B76", lineHeight: 1.55 }}>
            The certificate is issued once every department has cleared this request.
          </p>
          <Link to="/status/$submissionId" params={{ submissionId }} className="rounded-md text-sm font-medium inline-block mt-3" style={{ padding: "8px 14px", border: "1px solid #EAEAEC", color: "#27272A" }}>See where it is</Link>
        </div>
      </div>
    );
  }

  if (!isClearance) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ padding: 24 }}>
        <div className="text-center" style={{ maxWidth: 420 }}>
          <div style={{ fontSize: 16, fontWeight: 500, color: "#0F0F12" }}>No clearance certificate for this request</div>
          <p style={{ fontSize: 13.5, color: "#6B6B76", lineHeight: 1.55 }}>
            A certificate is issued when every department has cleared a leaver. {formName || "This request"} ends in its approval record instead.
          </p>
          <div className="flex gap-3 justify-center mt-4">
            <a href={`/records/${submissionId}`} className="rounded-md text-white text-sm font-medium" style={{ padding: "8px 14px", background: "var(--color-brand-500)" }}>Approval record (PDF)</a>
            <Link to="/status/$submissionId" params={{ submissionId }} className="rounded-md text-sm font-medium" style={{ padding: "8px 14px", border: "1px solid #EAEAEC", color: "#27272A" }}>Back to the request</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Controls — hidden when printing */}
      <div className="no-print flex items-center gap-3" style={{ padding: "16px 24px", borderBottom: "1px solid #EAEAEC", background: "#fff" }}>
        <Link to="/status/$submissionId" params={{ submissionId }} className="inline-flex items-center gap-1.5 text-sm" style={{ color: "#6B6B76" }}>
          <ArrowLeft size={14} /> Back to status
        </Link>
        <button
          onClick={() => window.print()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md text-white text-sm font-medium"
          style={{ padding: "7px 14px", background: "var(--color-brand-500)" }}
        >
          <Printer size={14} /> Print / Save PDF
        </button>
      </div>

      {/* Certificate */}
      <div className="certificate-page" style={{ padding: "40px 24px 60px", minHeight: "100vh", background: "#F9FAFB" }}>
        <div
          style={{
            maxWidth: 720,
            margin: "0 auto",
            background: "#fff",
            border: "1px solid #EAEAEC",
            borderRadius: 16,
            overflow: "hidden",
            boxShadow: "0 4px 24px rgba(0,0,0,0.06)",
          }}
        >
          {/* Header stripe */}
          <div style={{ background: "#E2136E", padding: "28px 40px 24px" }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-white font-medium" style={{ fontSize: 22, letterSpacing: "-0.01em" }}>{org || "\u00a0"}</div>
                <div style={{ color: "rgba(255,255,255,0.75)", fontSize: 12, marginTop: 2 }}>Internal Approval Management System</div>
              </div>
              {/* brand mark */}
              {/* The portal's own mark: a check, for sign-off. */}
              <svg width={44} height={44} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style={{ borderRadius: 10, background: "rgba(255,255,255,0.15)" }}>
                <path d="M28 52 L44 68 L74 32" fill="none" stroke="#fff" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>

          {/* Certificate title */}
          <div style={{ padding: "32px 40px 0", textAlign: "center" }}>
            <h1 style={{ fontSize: 24, fontWeight: 500, color: "#0F0F12", margin: "0 0 8px", letterSpacing: "-0.01em" }}>
              Company Clearance Certificate
            </h1>
            <p style={{ fontSize: 13, color: "#6B6B76", margin: 0 }}>
              This certifies that the following employee has completed all required clearance formalities.
            </p>
          </div>

          {/* Employee card */}
          <div style={{ margin: "28px 40px 0", padding: "20px 24px", background: "#F5F9FD", border: "1px solid #D8E6F5", borderRadius: 12 }}>
            <div className="flex items-center gap-4">
              <div
                className="flex items-center justify-center rounded-full font-medium text-white"
                style={{ width: 52, height: 52, background: "#E2136E", fontSize: 18, flexShrink: 0 }}
              >
                {submitter ? initials(submitter.name) : "?"}
              </div>
              <div>
                <div style={{ fontSize: 18, fontWeight: 500, color: "#0F0F12" }}>{submitter?.name ?? "—"}</div>
                <div style={{ fontSize: 13, color: "#6B6B76", marginTop: 2 }}>
                  {submitter?.designation ?? "—"}
                  {department ? ` · ${department}` : submitter?.department ? ` · ${submitter.department}` : ""}
                </div>
                <div style={{ fontSize: 12, color: "#9A9AA3", marginTop: 1, fontFamily: "monospace" }}>
                  {submitter?.employee_id ?? "—"}
                </div>
              </div>
            </div>
          </div>

          {/* Form + date details */}
          <div style={{ margin: "20px 40px 0", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {[
              { label: "Form Completed", value: formName },
              { label: "Submission Reference", value: refCode },
              { label: "Date Submitted", value: fmtDate(submittedAt) },
              { label: "Certificate Issued", value: fmtDate(new Date().toISOString()) },
            ].map(({ label, value }) => (
              <div key={label} style={{ padding: "12px 16px", background: "#F7F8FA", border: "1px solid #F2F4F7", borderRadius: 8 }}>
                <div style={{ fontSize: 10.5, fontWeight: 500, letterSpacing: "0.08em", textTransform: "uppercase", color: "#9A9AA3", marginBottom: 4 }}>{label}</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{value}</div>
              </div>
            ))}
          </div>

          {/* Approval signatures */}
          {approvals.length > 0 && (
            <div style={{ margin: "24px 40px 0" }}>
              <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: "0.12em", textTransform: "uppercase", color: "#3F3F46", marginBottom: 12 }}>
                Approved By
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
                {approvals.map((appr) => {
                  const emp = appr.approver_user_id ? employees[appr.approver_user_id] : undefined;
                  return (
                    <div key={appr.id} style={{ padding: "14px 16px", border: "1px solid #EAEAEC", borderRadius: 10, background: "#F7F8FA" }}>
                      <div
                        className="flex items-center justify-center rounded-full font-medium text-white mb-2"
                        style={{ width: 32, height: 32, background: "#5C8B6C", fontSize: 12 }}
                      >
                        ✓
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12", lineHeight: 1.3 }}>{emp?.name ?? appr.approver_user_id}</div>
                      <div style={{ fontSize: 11, color: "#6B6B76", marginTop: 2 }}>{emp?.designation ?? "Approver"}</div>
                      <div style={{ fontSize: 11.5, color: "#3F3F46", marginTop: 6 }}>{fmtDate(appr.acted_at)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Signed and sealed: whoever gave the final settlement, as the
              organisation's authorised signatory, and its seal. */}
          {approvals.length > 0 && (() => {
            const final = [...approvals].reverse().find((a) => /final settlement/i.test(`${a.stage_label ?? ""} ${a.lane_label ?? ""}`))
              ?? approvals[approvals.length - 1];
            const who = final.approver_user_id ? employees[final.approver_user_id] : undefined;
            const issued = fmtDate(final.acted_at ?? new Date().toISOString());
            return (
              <div className="flex items-end justify-between gap-6" style={{ margin: "28px 40px 0" }} data-testid="certificate-signatory">
                <div style={{ minWidth: 220 }}>
                  <div style={{ height: 56, display: "flex", alignItems: "flex-end" }}>
                    {final.signature
                      ? <img src={final.signature} alt={`Signature of ${who?.name ?? "the signatory"}`} style={{ maxHeight: 56, maxWidth: 220 }} />
                      : <span style={{ fontFamily: "'Brush Script MT', 'Segoe Script', cursive", fontSize: 28, color: "#27272A" }}>{who?.name ?? ""}</span>}
                  </div>
                  <div style={{ borderTop: "1px solid #0F0F12", marginTop: 4, paddingTop: 6, width: 240 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{who?.name ?? final.approver_user_id}</div>
                    <div style={{ fontSize: 11.5, color: "#3F3F46" }}>{who?.designation ?? "Authorised signatory"}{org ? `, ${org}` : ""}</div>
                    <div style={{ fontSize: 11, color: "#6B6B76", marginTop: 2 }}>Authorised signatory · {issued}</div>
                  </div>
                </div>
                <Seal org={org || "Approval Management"} date={issued} />
              </div>
            );
          })()}

          {/* QR + footer */}
          <div
            style={{
              margin: "28px 40px 0",
              paddingTop: 20,
              borderTop: "1px dashed #EAEAEC",
              display: "flex",
              alignItems: "flex-start",
              gap: 20,
              paddingBottom: 32,
            }}
          >
            <div style={{ flexShrink: 0 }}>
              <QRCodeSVG value={verifyUrl} size={88} fgColor="#0F0F12" bgColor="#fff" />
              <div style={{ fontSize: 9.5, color: "#9A9AA3", marginTop: 4, textAlign: "center" }}>Scan to verify</div>
            </div>
            <div style={{ fontSize: 12, color: "#6B6B76", lineHeight: 1.6 }}>
              <div style={{ fontWeight: 500, color: "#3F3F46", marginBottom: 4 }}>Document Authenticity</div>
              This certificate is issued by the Approval Management System and is valid as an official record of clearance.
              Verify authenticity by scanning the QR code or visiting:
              <div style={{ fontSize: 11, fontFamily: "monospace", color: "#9A9AA3", marginTop: 4, wordBreak: "break-all" }}>{verifyUrl}</div>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
          .certificate-page { padding: 0 !important; background: white !important; }
          /* A certificate is one sheet: scaled to fit A4, never split. */
          .certificate-page > * { zoom: 0.8; break-inside: avoid; box-shadow: none !important; }
        }
      `}</style>
    </>
  );
}

/** The organisation's seal: its name around the rim, the clearance and its date inside. */
function Seal({ org, date }: { org: string; date: string }) {
  const ring = `${org.toUpperCase()} • CLEARANCE • `;
  return (
    <svg width="118" height="118" viewBox="0 0 120 120" role="img" aria-label={`Seal of ${org}`} style={{ flexShrink: 0, transform: "rotate(-8deg)", opacity: 0.9 }}>
      <defs>
        <path id="seal-ring" d="M60,60 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" />
      </defs>
      <circle cx="60" cy="60" r="57" fill="none" stroke="#C70F60" strokeWidth="2.5" />
      <circle cx="60" cy="60" r="35" fill="none" stroke="#C70F60" strokeWidth="1.2" />
      <text fontSize="9.5" fontWeight="700" letterSpacing="1.4" fill="#C70F60">
        <textPath href="#seal-ring" textLength="272" lengthAdjust="spacingAndGlyphs">{ring.repeat(Math.max(1, Math.ceil(28 / ring.length)))}</textPath>
      </text>
      <text x="60" y="57" textAnchor="middle" fontSize="11" fontWeight="800" fill="#C70F60" letterSpacing="1">CLEARED</text>
      <text x="60" y="71" textAnchor="middle" fontSize="8.5" fill="#C70F60">{date}</text>
    </svg>
  );
}
