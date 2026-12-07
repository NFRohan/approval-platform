import { LoadingRows } from "@/components/Loading";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Archive, Copy, MoreHorizontal, Building2, CalendarDays, ChevronDown, DoorOpen, FilePen, FileText, Gift, HandCoins, HeartHandshake, Megaphone, Pencil, Plus, Search, ShieldCheck, Trash2, Users, type LucideIcon } from "lucide-react";
import { PRIMARY } from "@/components/admin/kit";
import { useOutsideClose } from "@/components/campaigns/Bits";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { fmtDate } from "@/lib/dates";

export const Route = createFileRoute("/forms/")({
  head: () => ({
    meta: [{ title: "Available Forms · Admin Services Portal" }],
  }),
  component: FormsPage,
});

type FormRow = {
  id: string;
  name: string;
  status: string | null;
  audience_departments?: string[] | null;
  classification?: string | null;
  keywords?: string[] | null;
  category: string | null;
  created_by: string | null;
  created_at: string | null;
};

type Creator = { name: string; designation: string | null };

/** A glyph for a form, from its name or, failing that, its division. */
function iconFor(f: { name: string; category: string | null }): LucideIcon {
  const n = f.name.toLowerCase();
  if (/gift|hospitality/.test(n)) return Gift;
  if (/donation|charit/.test(n)) return HeartHandshake;
  if (/leave/.test(n)) return CalendarDays;
  if (/gate pass|access/.test(n)) return DoorOpen;
  if (/campaign|nfa|mno/.test(n)) return Megaphone;
  if (/expense|advance|allowance|capex|capital|claim|fund/.test(n)) return HandCoins;
  switch ((f.category ?? "").toLowerCase()) {
    case "hr": return Users;
    case "admin": return Building2;
    case "compliance": return ShieldCheck;
    case "commercial": return Megaphone;
    case "finance": return HandCoins;
  }
  return FileText;
}

const CLASS_WORD: Record<string, string> = { budgetary: "Budgetary", non_budgetary: "Non-budgetary", regulatory: "Regulatory", operational: "Operational" };


// The divisions the scope of work names. Compliance holds the ABC
// declarations; Commercial the campaign requests and their NFAs.
const TABS = ["Finance", "HR", "Admin", "Compliance", "Commercial"] as const;
// "Drafts" sits after the categories, for whoever builds forms: unpublished
// forms used to be listed above everything, pushing the forms down.
type Tab = (typeof TABS)[number] | "Drafts";

function FormsPage() {
  const [forms, setForms] = useState<FormRow[]>([]);
  const [creators, setCreators] = useState<Record<string, Creator>>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("HR");
  // Find a form by its name or keywords, across every tab; or narrow a
  // tab to budgetary or non-budgetary NFAs.
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("");
  const { currentUser, can } = useCurrentUser();
  // Whoever designs workflows manages the published ones — a permission
  // from their roles, not one person's id.
  const isAdmin = can("forms.build");
  const [myDepartment, setMyDepartment] = useState<string | null>(null);
  // Forms not yet published, or unpublished: only whoever builds forms
  // sees them, here, so a draft can be finished or thrown away instead of
  // vanishing (the builder opens on a new form).
  const [drafts, setDrafts] = useState<(FormRow & { requests: number })[]>([]);
  const loadDrafts = useCallback(async () => {
    if (!isAdmin) { setDrafts([]); return; }
    const { data } = await db.from("form_templates")
      .select("id, name, status, category, created_by, created_at, audience_departments, classification, keywords")
      .eq("status", "draft").order("created_at", { ascending: false });
    const rows = (data ?? []) as FormRow[];
    const counts: Record<string, number> = {};
    if (rows.length) {
      const { data: subs } = await db.from("form_submissions").select("form_template_id").in("form_template_id", rows.map((r) => r.id));
      for (const r of (subs ?? []) as { form_template_id: string }[]) counts[r.form_template_id] = (counts[r.form_template_id] ?? 0) + 1;
    }
    setDrafts(rows.map((r) => ({ ...r, requests: counts[r.id] ?? 0 })));
  }, [isAdmin]);
  useEffect(() => { void loadDrafts(); }, [loadDrafts, currentUser.employee_id]);
  const navigate = useNavigate();

  useEffect(() => {
    (async () => {
      const { data } = await db
        .from("form_templates")
        .select("id, name, status, category, created_by, created_at, audience_departments, classification, keywords")
        .eq("status", "published")
        .order("created_at", { ascending: false });
      const rows = (data ?? []) as FormRow[];
      setForms(rows);
      const { data: me } = await db.from("employees").select("department").eq("employee_id", currentUser.employee_id).maybeSingle();
      setMyDepartment((me as { department: string | null } | null)?.department ?? null);

      // The card used to name a person who was typed into the markup and
      // did not exist in the employee table. Resolve the real one.
      const ids = Array.from(
        new Set(rows.map((r) => r.created_by).filter(Boolean) as string[]),
      );
      if (ids.length > 0) {
        const { data: emps } = await db
          .from("employees")
          .select("employee_id, name, designation")
          .in("employee_id", ids);
        const map: Record<string, Creator> = {};
        (emps ?? []).forEach((e: { employee_id: string; name: string; designation: string | null }) => {
          map[e.employee_id] = { name: e.name, designation: e.designation };
        });
        setCreators(map);
      }
      setLoading(false);
    })();
  }, [currentUser.employee_id]);

  function handleDeleted(id: string) {
    setForms((prev) => prev.filter((f) => f.id !== id));
    void loadDrafts();
  }

  // A form for some departments is offered to them; a designer sees all
  // of them. The database refuses a request from outside the audience
  // either way.
  const offered = (f: FormRow) =>
    isAdmin || !f.audience_departments?.length || (!!myDepartment && f.audience_departments.includes(myDepartment));
  const term = q.trim().toLowerCase();
  const visible = forms.filter((f) =>
    offered(f)
    && (term
      ? f.name.toLowerCase().includes(term) || (f.keywords ?? []).some((k) => k.toLowerCase().includes(term))
      : (f.category ?? "").toLowerCase() === tab.toLowerCase())
    && (!cls || f.classification === cls),
  );

  const countIn = (t: string) => forms.filter((f) => offered(f) && (f.category ?? "").toLowerCase() === t.toLowerCase()).length;
  const tabs = [...TABS, ...(isAdmin && drafts.length > 0 ? ["Drafts" as const] : [])];

  return (
    <div className="mx-auto flex flex-col" style={{ padding: "18px 28px 40px", gap: 18, maxWidth: 1480 }}>
      <div className="flex flex-wrap items-center justify-between" style={{ gap: 12, padding: "4px 2px 2px" }}>
        <div className="flex flex-col" style={{ gap: 3 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Available Forms</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Forms you can fill, grouped by division.</p>
        </div>
        {isAdmin && (
          <Link to="/builder" className="inline-flex items-center"
            style={{ gap: 6, height: 36, padding: "0 14px", borderRadius: 9, background: PRIMARY, color: "#FFFFFF", fontSize: 13.5, fontWeight: 500, textDecoration: "none" }}>
            <Plus size={15} strokeWidth={1.8} /> New form
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
        {/* The divisions, as the design's segmented tabs; searching looks across all of them. */}
        <div role="tablist" aria-label="Divisions" className="tabs-scroll"
          style={{ display: "flex", maxWidth: "100%", gap: 2, padding: 4, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 12, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflowX: "auto", opacity: term ? 0.45 : 1 }}>
          {tabs.map((t) => {
            const active = t === tab;
            const n = t === "Drafts" ? drafts.length : countIn(t);
            return (
              <button key={t} role="tab" aria-selected={active} onClick={() => setTab(t)}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 34, padding: "0 14px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", flexShrink: 0,
                  ...(active ? { background: PRIMARY, color: "#FFFFFF", fontWeight: 500 } : { background: "transparent", color: "#27272A" }) }}>
                {t}
                <span style={{ fontSize: 12.5, fontWeight: 400, color: active ? "rgba(255,255,255,0.72)" : "#9A9AA3" }}>{n}</span>
              </button>
            );
          })}
        </div>
        <div role="search" className="flex items-center" style={{ gap: 6, flex: "0 1 440px", minWidth: 240 }}>
          <label style={{ flex: 1, minWidth: 0, position: "relative", display: "block" }}>
            <Search size={14} strokeWidth={1.6} style={{ position: "absolute", left: 10, top: 10, color: "#9A9AA3" }} />
            <input
              aria-label="Find a form"
              placeholder="Find a form: capex, leave, campaign…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ height: 34, boxSizing: "border-box", border: "1px solid #EAEAEC", borderRadius: 8, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", width: "100%", padding: "0 10px 0 31px" }}
            />
          </label>
          <select aria-label="Classification" value={cls} onChange={(e) => setCls(e.target.value)}
            style={{ height: 34, fontSize: 13, color: "#3F3F46", borderRadius: 8 }}>
            <option value="">Every classification</option>
            <option value="budgetary">Budgetary</option>
            <option value="non_budgetary">Non-budgetary</option>
            <option value="regulatory">Regulatory</option>
            <option value="operational">Operational</option>
          </select>
        </div>
      </div>

      {tab === "Drafts" && !term ? (
        isAdmin && drafts.length > 0 ? (
          <DraftForms drafts={drafts} creators={creators}
            onEdit={(id) => navigate({ to: "/builder", search: { templateId: id } })}
            onChanged={loadDrafts} />
        ) : (
          <Empty>No drafts.</Empty>
        )
      ) : (
      <section aria-label={term ? "Forms found" : `${tab} forms`} className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))" }}>
        {loading && (
          <div style={{ gridColumn: "1 / -1" }}>
            <LoadingRows rows={4} height={104} />
          </div>
        )}
        {!loading && visible.map((f) => (
          <FormCard
            key={f.id}
            form={f}
            creator={f.created_by ? creators[f.created_by] : undefined}
            isAdmin={isAdmin}
            onEdit={() => navigate({ to: "/builder", search: { templateId: f.id } })}
            onDeleted={() => handleDeleted(f.id)}
          />
        ))}
        {!loading && visible.length === 0 && (
          <div style={{ gridColumn: "1 / -1" }}>
            <Empty>{term ? <>No form matches “{q}”.</> : <>No published forms in {tab}.</>}</Empty>
          </div>
        )}
      </section>
      )}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "48px 20px", textAlign: "center", fontSize: 13.5, color: "#6B6B76", border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF" }}>
      {children}
    </div>
  );
}

function FormCard({
  form,
  creator,
  isAdmin,
  onEdit,
  onDeleted,
}: {
  form: FormRow;
  creator?: Creator;
  isAdmin: boolean;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useOutsideClose(menu, () => setMenu(false));
  const [copying, setCopying] = useState(false);
  const navigate = useNavigate();

  // A new draft from this one, opened in the builder to make it its own.
  async function copy() {
    setCopying(true);
    const { data, error } = await db.rpc("copy_form", { p_form: form.id, p_name: null });
    setCopying(false);
    if (error) return void toast.error(error.message);
    toast.success(`A copy of ${form.name} is in Drafts — make it your own, then publish it`);
    navigate({ to: "/builder", search: { templateId: data as string } });
  }

  async function handleDelete() {
    setDeleting(true);
    await db.from("form_templates").update({ status: "draft" }).eq("id", form.id);
    setDeleting(false);
    onDeleted();
  }

  const Icon = iconFor(form);
  const item: React.CSSProperties = { display: "flex", alignItems: "center", gap: 9, width: "100%", height: 34, padding: "0 12px", border: 0, background: "transparent", borderRadius: 7, fontSize: 13, textAlign: "left", cursor: "pointer", color: "#27272A", whiteSpace: "nowrap" };
  const square: React.CSSProperties = { width: 34, height: 34, border: "1px solid #EAEAEC", background: "#FFFFFF", borderRadius: 8, color: "#3F3F46", display: "inline-flex", alignItems: "center", justifyContent: "center" };
  return (
    <article className="form-row" style={{ border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div className="flex flex-col" style={{ padding: "16px 18px", gap: 14, flex: 1 }}>
        <div className="flex items-start" style={{ gap: 12 }}>
          <span style={{ width: 38, height: 38, borderRadius: 10, background: "#F3F5F8", border: "1px solid #ECEEF2", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Icon size={17} strokeWidth={1.5} />
          </span>
          <div className="flex flex-col min-w-0" style={{ flex: 1, gap: 3 }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>{form.name}</h2>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
              {form.category ? `${form.category} form` : "Uncategorised"}
              {form.classification ? ` · ${CLASS_WORD[form.classification] ?? form.classification}` : ""}
            </span>
          </div>
          <span data-st={form.status} className="inline-flex items-center cu-form-st" style={{ gap: 5, height: 22, padding: "0 8px", borderRadius: 6, fontSize: 12, flexShrink: 0,
            ...(form.status === "published" ? { background: "#EEF3EF", color: "#375340" } : { background: "#F2F4F7", color: "#3F3F46" }) }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: form.status === "published" ? "#527B60" : "#9A9AA3" }} />
            {form.status === "published" ? "Published" : "Draft"}
          </span>
        </div>
        {(form.keywords ?? []).length > 0 && (
          <div className="flex flex-wrap" style={{ gap: 4 }}>
            {(form.keywords ?? []).slice(0, 5).map((k) => (
              <span key={k} style={{ fontSize: 12, color: "#3F3F46", background: "#F3F5F8", borderRadius: 6, padding: "0 7px", lineHeight: "22px" }}>#{k}</span>
            ))}
          </div>
        )}
        <div className="flex items-center" style={{ gap: 8, marginTop: "auto" }}>
          {creator ? (
            <>
              <span style={{ width: 22, height: 22, borderRadius: "50%", background: "#ECEEF2", color: "#27272A", fontSize: 10, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {creator.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}
              </span>
              <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
                Created by <span style={{ color: "#0F0F12" }}>{creator.name}</span>{creator.designation ? ` · ${creator.designation}` : ""}
              </span>
            </>
          ) : (
            <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Creator not recorded</span>
          )}
        </div>
      </div>

      <div className="flex items-center" style={{ gap: 6, padding: "10px 12px 10px 18px", borderTop: "1px solid #EEF0F4", background: "#F7F8FA" }}>
        {confirming ? (
          <div className="flex items-center flex-1" style={{ gap: 6 }}>
            <span style={{ fontSize: 12.5, color: "#6B6B76", flex: 1 }}>Unpublish? It moves to Drafts; requests raised are kept.</span>
            <button onClick={handleDelete} disabled={deleting}
              style={{ height: 30, padding: "0 12px", borderRadius: 7, border: 0, background: "#B4372D", color: "#fff", fontSize: 12.5, fontWeight: 500, opacity: deleting ? 0.6 : 1 }}>
              {deleting ? "…" : "Yes"}
            </button>
            <button onClick={() => setConfirming(false)}
              style={{ height: 30, padding: "0 12px", borderRadius: 7, border: "1px solid #EAEAEC", background: "#fff", color: "#27272A", fontSize: 12.5 }}>
              No
            </button>
          </div>
        ) : (
          <>
            <Link
              to="/forms/$formId"
              params={{ formId: form.id }}
              className="inline-flex items-center justify-center"
              style={{ flex: 1, gap: 6, height: 34, borderRadius: 8, background: PRIMARY, color: "#FFFFFF", fontSize: 13.5, fontWeight: 500, textDecoration: "none" }}
            >
              Fill form
            </Link>
            {isAdmin && (
              <span ref={menuRef as React.RefObject<HTMLSpanElement>} style={{ position: "relative" }}>
                <button onClick={() => setMenu(!menu)} title="More" aria-label={`More for ${form.name}`} aria-haspopup="menu" aria-expanded={menu}
                  className="hover:bg-[#F3F5F8]" style={square}>
                  <MoreHorizontal size={16} strokeWidth={1.6} />
                </button>
                {menu && (
                  <span role="menu" style={{ position: "absolute", right: 0, bottom: 40, minWidth: 200, padding: 5, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 11,
                                             boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18)", display: "flex", flexDirection: "column", gap: 1, zIndex: 20 }}>
                    <button role="menuitem" onClick={() => { setMenu(false); onEdit(); }} className="hover:bg-[#F2F4F7]" style={item}>
                      <Pencil size={14} strokeWidth={1.6} />Edit form
                    </button>
                    <button role="menuitem" onClick={() => { setMenu(false); void copy(); }} disabled={copying} className="hover:bg-[#F2F4F7]" style={item}
                      title="A new draft with the same questions, approvers, notifications and settings">
                      <Copy size={14} strokeWidth={1.6} />{copying ? "Copying…" : "Make a copy"}
                    </button>
                    <button role="menuitem" onClick={() => { setMenu(false); setConfirming(true); }} className="hover:bg-[#F2F4F7]" style={{ ...item, color: "#B4372D" }}
                      title="It moves to Drafts; requests already raised are kept">
                      <Archive size={14} strokeWidth={1.6} />Unpublish form
                    </button>
                  </span>
                )}
              </span>
            )}
          </>
        )}
      </div>
    </article>
  );
}

/** Unpublished forms, for whoever builds forms: finish one, or delete one nobody used. */
function DraftForms({ drafts, creators, onEdit, onChanged }: {
  drafts: (FormRow & { requests: number })[];
  creators: Record<string, Creator>;
  onEdit: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(true);
  const [confirm, setConfirm] = useState<string | null>(null);
  const remove = async (f: FormRow) => {
    const { error } = await db.rpc("delete_form", { p_form: f.id });
    if (error) return void toast.error(error.message);
    toast.success(`${f.name} deleted`);
    setConfirm(null);
    await onChanged();
  };
  return (
    <section className="bg-white" style={{ border: "1px solid #EAEAEC", borderRadius: 14, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", overflow: "hidden" }} data-testid="draft-forms">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 text-left"
        style={{ padding: "12px 16px", background: "none", border: "none", cursor: "pointer" }} aria-expanded={open}>
        <FilePen size={15} style={{ color: "#6B6B76" }} />
        <span style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>Drafts</span>
        <span className="rounded-full" style={{ fontSize: 11.5, fontWeight: 500, padding: "1px 8px", background: "#F2F4F7", color: "#3F3F46" }}>{drafts.length}</span>
        <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Not published: only form builders see these.</span>
        <ChevronDown size={14} style={{ marginLeft: "auto", color: "#9A9AA3", transform: open ? "none" : "rotate(-90deg)" }} />
      </button>
      {open && drafts.map((f) => (
        <div key={f.id} className="flex items-center gap-3 flex-wrap" style={{ padding: "10px 16px", borderTop: "1px solid #F2F4F7" }}>
          <div className="flex-1" style={{ minWidth: 220 }}>
            <div style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{f.name}</div>
            <div style={{ fontSize: 12, color: "#6B6B76" }}>
              {f.category ? `${f.category} form` : "Uncategorised"}
              {f.created_by && creators[f.created_by] ? ` · by ${creators[f.created_by].name}` : ""}
              {f.requests > 0 ? ` · ${f.requests} request${f.requests === 1 ? "" : "s"} raised while it was published` : " · never used"}
            </div>
          </div>
          {confirm === f.id ? (
            <span className="inline-flex items-center gap-1.5" style={{ fontSize: 12.5 }}>
              <span style={{ color: "#3F3F46" }}>Delete it for good?</span>
              <button type="button" onClick={() => void remove(f)} className="rounded-md text-white" style={{ padding: "5px 10px", background: "#DC2626", border: "none" }}>Delete</button>
              <button type="button" onClick={() => setConfirm(null)} className="rounded-md" style={{ padding: "5px 10px", border: "1px solid #EAEAEC", background: "#fff", color: "#3F3F46" }}>Keep</button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2">
              <button type="button" onClick={() => onEdit(f.id)} className="inline-flex items-center gap-1.5 rounded-md"
                style={{ padding: "6px 12px", fontSize: 12.5, border: "1px solid #EAEAEC", background: "#fff", color: "#27272A" }}>
                <Pencil size={13} /> Edit and publish
              </button>
              <button type="button" disabled={f.requests > 0} onClick={() => setConfirm(f.id)}
                title={f.requests > 0 ? "It has requests; it stays as their record" : "Delete this draft"}
                className="inline-flex items-center gap-1.5 rounded-md"
                style={{ padding: "6px 12px", fontSize: 12.5, border: "1px solid #FECACA", background: "#fff", color: f.requests > 0 ? "#DCDCE0" : "#B91C1C", cursor: f.requests > 0 ? "not-allowed" : "pointer" }}>
                <Trash2 size={13} /> Delete
              </button>
            </span>
          )}
        </div>
      ))}
    </section>
  );
}
