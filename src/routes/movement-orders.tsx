import { HiddenGate } from "@/components/HiddenGate";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  Loader2,
  MapPin,
  Package,
  Plus,
  Truck,
  User,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { toCsv, downloadCsv } from "@/lib/csv";
import { fmtDate } from "@/lib/dates";

export const Route = createFileRoute("/movement-orders")({
  head: () => ({
    meta: [{ title: "Movement Orders · Admin Services Portal" }],
  }),
  // Switched off for now (src/lib/features.ts).
  component: () => <HiddenGate path="/movement-orders"><MovementOrdersPage /></HiddenGate>,
});

type MO = {
  id: string;
  ref_number: string;
  requester_id: string;
  item_name: string;
  item_type: string | null;
  item_id: string | null;
  quantity: number;
  source_location: string;
  source_venue_id: string | null;
  destination_location: string;
  destination_venue_id: string | null;
  justification: string | null;
  preferred_time: string | null;
  assigned_mover_id: string | null;
  status: string;
  admin_comment: string | null;
  created_at: string | null;
  requesterName?: string;
  moverName?: string | null;
};

type Item = { id: string; name: string; type: string | null }
type Venue = { id: string; name: string; floor: string | null }
type ItemStock = { id: string; item_id: string; venue_id: string; quantity: number; reserved_quantity: number }

const ITEM_TYPES = ["Furniture", "IT Equipment", "Office Supplies", "Documents", "Stationery", "Others"];
const FLOORS = ["Ground Floor", "1st Floor", "2nd Floor", "3rd Floor", "4th Floor", "5th Floor", "6th Floor", "7th Floor", "8th Floor", "Basement"];

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  submitted:    { label: "Submitted",    color: "#6C5461", bg: "#F4EFF2" },
  approved:     { label: "Approved",     color: "#166537", bg: "#E3F5EB" },
  in_transit:   { label: "In Transit",   color: "#92500E", bg: "#F2E2D3" },
  completed:    { label: "Completed",    color: "#166537", bg: "#E3F5EB" },
  rejected:     { label: "Rejected",     color: "#B91C1C", bg: "#FEF2F2" },
  on_hold:      { label: "On Hold",      color: "#6B7280", bg: "#F3F4F6" },
};


function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABELS[status] ?? { label: status, color: "#3F3F46", bg: "#F2F4F7" };
  return (
    <span
      className="inline-flex items-center rounded-full font-medium"
      style={{ padding: "3px 10px", fontSize: 11.5, color: s.color, background: s.bg, border: `1px solid ${s.color}22` }}
    >
      {s.label}
    </span>
  );
}

function AdminBar({ onNavigate }: { onNavigate: (v: View) => void }) {
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [venueCount, setVenueCount] = useState<number | null>(null);

  useEffect(() => {
    db.from("items").select("id", { count: "exact", head: true }).then(({ count }) => setItemCount(count ?? 0));
    db.from("venues").select("id", { count: "exact", head: true }).then(({ count }) => setVenueCount(count ?? 0));
  }, []);

  const navItems: { label: string; view: View }[] = [
    { label: `Items${itemCount !== null ? ` (${itemCount})` : ""}`, view: "items" },
    { label: `Venues${venueCount !== null ? ` (${venueCount})` : ""}`, view: "venues" },
    { label: "Stock grid", view: "stock" },
  ];

  return (
    <div className="flex items-center gap-2 flex-wrap mb-5 rounded-lg"
      style={{ padding: "8px 12px", background: "#EEF4FB", border: "1px solid #D8E6F5" }}>
      <span style={{ fontSize: 11, fontWeight: 500, color: "#27272A", marginRight: 4 }}>Inventory</span>
      {navItems.map(({ label, view }) => (
        <button key={view} onClick={() => onNavigate(view)}
          style={{ padding: "3px 10px", fontSize: 12, borderRadius: 4, border: "1px solid #D8E6F5", background: "#fff", color: "#3F3F46", cursor: "pointer" }}>
          {label}
        </button>
      ))}
    </div>
  );
}

function ItemsView({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formType, setFormType] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await db.from("items").select("*").order("name");
    setItems((data ?? []) as Item[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function startAdd() { setFormName(""); setFormType(""); setAdding(true); setEditingId(null); }
  function startEdit(item: Item) { setFormName(item.name); setFormType(item.type ?? ""); setEditingId(item.id); setAdding(false); }
  function cancelForm() { setAdding(false); setEditingId(null); }

  async function saveItem() {
    if (!formName.trim()) { toast.error("Name is required"); return; }
    setSaving(true);
    const payload = { name: formName.trim(), type: formType.trim() || null };
    const { error } = editingId
      ? await db.from("items").update(payload).eq("id", editingId)
      : await db.from("items").insert(payload);
    setSaving(false);
    if (error) { toast.error("Failed to save: " + error.message); return; }
    toast.success(editingId ? "Item updated" : "Item added");
    cancelForm();
    void load();
  }

  async function deleteItem(id: string) {
    const { error } = await db.from("items").delete().eq("id", id);
    if (error) { toast.error("Cannot delete: " + error.message); return; }
    toast.success("Item deleted");
    void load();
  }

  return (
    <div className="max-w-3xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <button onClick={onBack} style={{ fontSize: 12.5, color: "#6B6B76", background: "none", border: "none", cursor: "pointer", marginBottom: 12 }}>
        ← Back to Movement Orders
      </button>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 500, color: "#0F0F12", margin: 0 }}>Manage Items</h1>
          <p style={{ marginTop: 4, fontSize: 13, color: "#6B6B76" }}>Item catalog used in movement orders.</p>
        </div>
        {!adding && !editingId && (
          <button onClick={startAdd} className="inline-flex items-center gap-1.5 rounded-lg"
            style={{ padding: "8px 14px", fontSize: 13, fontWeight: 500, background: "var(--color-brand-500)", color: "#fff", border: "none", cursor: "pointer" }}>
            <Plus size={13} /> Add Item
          </button>
        )}
      </div>

      {(adding || editingId) && (
        <div className="rounded-xl bg-white mb-4" style={{ padding: 16, border: "1px solid #4A6FA533" }}>
          <div className="flex gap-3 flex-wrap">
            <label className="flex flex-col gap-1 flex-1" style={{ minWidth: 140 }}>
              <span style={{ fontSize: 11.5, color: "#27272A", fontWeight: 500 }}>Name *</span>
              <input style={inputStyle} value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. Office Chair" />
            </label>
            <label className="flex flex-col gap-1 flex-1" style={{ minWidth: 120 }}>
              <span style={{ fontSize: 11.5, color: "#27272A", fontWeight: 500 }}>Type</span>
              <div style={{ position: "relative" }}>
                <select style={{ ...inputStyle, appearance: "none" }} value={formType} onChange={(e) => setFormType(e.target.value)}>
                  <option value="">Select…</option>
                  {ITEM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
              </div>
            </label>
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={saveItem} disabled={saving}
              style={{ padding: "6px 14px", fontSize: 12, borderRadius: 6, background: "#1F1F22", color: "#fff", border: "none", cursor: saving ? "not-allowed" : "pointer" }}>
              {saving ? "Saving…" : editingId ? "Save Changes" : "Add Item"}
            </button>
            <button onClick={cancelForm} style={{ padding: "6px 12px", fontSize: 12, borderRadius: 6, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46", cursor: "pointer" }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2" style={{ fontSize: 13, color: "#9A9AA3", padding: "32px 0" }}>
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl text-center" style={{ padding: "48px 24px", border: "1px dashed #EAEAEC", color: "#9A9AA3", fontSize: 13 }}>
          No items yet. Add one to get started.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-xl bg-white"
              style={{ padding: "12px 16px", border: "1px solid #EAEAEC" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{item.name}</div>
                {item.type && <div style={{ fontSize: 12, color: "#6B6B76", marginTop: 2 }}>{item.type}</div>}
              </div>
              <div className="flex gap-2">
                <button onClick={() => startEdit(item)}
                  style={{ padding: "4px 10px", fontSize: 12, borderRadius: 5, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46", cursor: "pointer" }}>Edit</button>
                <button onClick={() => deleteItem(item.id)}
                  style={{ padding: "4px 10px", fontSize: 12, borderRadius: 5, background: "#fff", border: "1px solid #FECACA", color: "#B91C1C", cursor: "pointer" }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function VenuesView({ onBack }: { onBack: () => void }) {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formFloor, setFormFloor] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await db.from("venues").select("*").order("name");
    setVenues((data ?? []) as Venue[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function startAdd() { setFormName(""); setFormFloor(""); setAdding(true); setEditingId(null); }
  function startEdit(v: Venue) { setFormName(v.name); setFormFloor(v.floor ?? ""); setEditingId(v.id); setAdding(false); }
  function cancelForm() { setAdding(false); setEditingId(null); }

  async function saveVenue() {
    if (!formName.trim()) { toast.error("Name is required"); return; }
    setSaving(true);
    const payload = { name: formName.trim(), floor: formFloor.trim() || null };
    const { error } = editingId
      ? await db.from("venues").update(payload).eq("id", editingId)
      : await db.from("venues").insert(payload);
    setSaving(false);
    if (error) { toast.error("Failed to save: " + error.message); return; }
    toast.success(editingId ? "Venue updated" : "Venue added");
    cancelForm();
    void load();
  }

  async function deleteVenue(id: string) {
    const { error } = await db.from("venues").delete().eq("id", id);
    if (error) { toast.error("Cannot delete: " + error.message); return; }
    toast.success("Venue deleted");
    void load();
  }

  return (
    <div className="max-w-3xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <button onClick={onBack} style={{ fontSize: 12.5, color: "#6B6B76", background: "none", border: "none", cursor: "pointer", marginBottom: 12 }}>
        ← Back to Movement Orders
      </button>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 500, color: "#0F0F12", margin: 0 }}>Manage Venues</h1>
          <p style={{ marginTop: 4, fontSize: 13, color: "#6B6B76" }}>Venue catalog used in movement orders.</p>
        </div>
        {!adding && !editingId && (
          <button onClick={startAdd} className="inline-flex items-center gap-1.5 rounded-lg"
            style={{ padding: "8px 14px", fontSize: 13, fontWeight: 500, background: "var(--color-brand-500)", color: "#fff", border: "none", cursor: "pointer" }}>
            <Plus size={13} /> Add Venue
          </button>
        )}
      </div>

      {(adding || editingId) && (
        <div className="rounded-xl bg-white mb-4" style={{ padding: 16, border: "1px solid #4A6FA533" }}>
          <div className="flex gap-3 flex-wrap">
            <label className="flex flex-col gap-1 flex-1" style={{ minWidth: 140 }}>
              <span style={{ fontSize: 11.5, color: "#27272A", fontWeight: 500 }}>Name *</span>
              <input style={inputStyle} value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. Ground Floor Storage" />
            </label>
            <label className="flex flex-col gap-1 flex-1" style={{ minWidth: 120 }}>
              <span style={{ fontSize: 11.5, color: "#27272A", fontWeight: 500 }}>Floor</span>
              <div style={{ position: "relative" }}>
                <select style={{ ...inputStyle, appearance: "none" }} value={formFloor} onChange={(e) => setFormFloor(e.target.value)}>
                  <option value="">Select…</option>
                  {FLOORS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
              </div>
            </label>
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={saveVenue} disabled={saving}
              style={{ padding: "6px 14px", fontSize: 12, borderRadius: 6, background: "#1F1F22", color: "#fff", border: "none", cursor: saving ? "not-allowed" : "pointer" }}>
              {saving ? "Saving…" : editingId ? "Save Changes" : "Add Venue"}
            </button>
            <button onClick={cancelForm} style={{ padding: "6px 12px", fontSize: 12, borderRadius: 6, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46", cursor: "pointer" }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2" style={{ fontSize: 13, color: "#9A9AA3", padding: "32px 0" }}>
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : venues.length === 0 ? (
        <div className="rounded-xl text-center" style={{ padding: "48px 24px", border: "1px dashed #EAEAEC", color: "#9A9AA3", fontSize: 13 }}>
          No venues yet. Add one to get started.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {venues.map((venue) => (
            <div key={venue.id} className="flex items-center justify-between rounded-xl bg-white"
              style={{ padding: "12px 16px", border: "1px solid #EAEAEC" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{venue.name}</div>
                {venue.floor && <div style={{ fontSize: 12, color: "#6B6B76", marginTop: 2 }}>{venue.floor}</div>}
              </div>
              <div className="flex gap-2">
                <button onClick={() => startEdit(venue)}
                  style={{ padding: "4px 10px", fontSize: 12, borderRadius: 5, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46", cursor: "pointer" }}>Edit</button>
                <button onClick={() => deleteVenue(venue.id)}
                  style={{ padding: "4px 10px", fontSize: 12, borderRadius: 5, background: "#fff", border: "1px solid #FECACA", color: "#B91C1C", cursor: "pointer" }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function StockGridView({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, ItemStock>>({});
  const [loading, setLoading] = useState(true);
  const [editingCell, setEditingCell] = useState<{ itemId: string; venueId: string } | null>(null);
  const [cellInput, setCellInput] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: itemsData }, { data: venuesData }, { data: stockData }] = await Promise.all([
      db.from("items").select("*").order("name"),
      db.from("venues").select("*").order("name"),
      db.from("item_stock").select("*"),
    ]);
    setItems((itemsData ?? []) as Item[]);
    setVenues((venuesData ?? []) as Venue[]);
    const map: Record<string, ItemStock> = {};
    ((stockData ?? []) as ItemStock[]).forEach((s) => { map[`${s.item_id}:${s.venue_id}`] = s; });
    setStockMap(map);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function startEdit(itemId: string, venueId: string) {
    const existing = stockMap[`${itemId}:${venueId}`];
    setCellInput(String(existing?.quantity ?? 0));
    setEditingCell({ itemId, venueId });
  }

  async function saveCell() {
    if (!editingCell) return;
    const qty = parseInt(cellInput, 10);
    if (isNaN(qty) || qty < 0) { toast.error("Enter a valid quantity"); return; }
    setSaving(true);
    const existing = stockMap[`${editingCell.itemId}:${editingCell.venueId}`];
    const { error } = existing
      ? await db.from("item_stock").update({ quantity: qty }).eq("id", existing.id)
      : await db.from("item_stock").insert({ item_id: editingCell.itemId, venue_id: editingCell.venueId, quantity: qty, reserved_quantity: 0 });
    setSaving(false);
    if (error) { toast.error("Failed to save: " + error.message); return; }
    setEditingCell(null);
    void load();
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto" style={{ padding: "32px 28px" }}>
        <div className="flex items-center gap-2" style={{ fontSize: 13, color: "#9A9AA3" }}>
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <button onClick={onBack} style={{ fontSize: 12.5, color: "#6B6B76", background: "none", border: "none", cursor: "pointer", marginBottom: 12 }}>
        ← Back to Movement Orders
      </button>
      <div className="mb-6">
        <h1 style={{ fontSize: 22, fontWeight: 500, color: "#0F0F12", margin: 0 }}>Stock Grid</h1>
        <p style={{ marginTop: 4, fontSize: 13, color: "#6B6B76" }}>Click a cell to set stock. Shows total / reserved.</p>
      </div>

      {items.length === 0 || venues.length === 0 ? (
        <div className="rounded-xl text-center" style={{ padding: "48px 24px", border: "1px dashed #EAEAEC", color: "#9A9AA3", fontSize: 13 }}>
          Add items and venues first before managing stock.
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%" }}>
            <thead>
              <tr>
                <th style={{ padding: "8px 12px", background: "#F2F4F7", border: "1px solid #EAEAEC", textAlign: "left", fontWeight: 500, color: "#27272A", minWidth: 140 }}>
                  Item
                </th>
                {venues.map((v) => (
                  <th key={v.id} style={{ padding: "8px 12px", background: "#F2F4F7", border: "1px solid #EAEAEC", fontWeight: 500, color: "#27272A", minWidth: 100, textAlign: "center" }}>
                    {v.name}
                    {v.floor && <div style={{ fontSize: 10, fontWeight: 400, color: "#9A9AA3" }}>{v.floor}</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ padding: "8px 12px", border: "1px solid #EAEAEC", background: "#F7F8FA", fontWeight: 500, color: "#0F0F12" }}>
                    {item.name}
                    {item.type && <div style={{ fontSize: 10, color: "#9A9AA3" }}>{item.type}</div>}
                  </td>
                  {venues.map((venue) => {
                    const stock = stockMap[`${item.id}:${venue.id}`];
                    const available = stock ? stock.quantity - stock.reserved_quantity : 0;
                    const isEditing = editingCell?.itemId === item.id && editingCell?.venueId === venue.id;
                    const isLow = !!stock && available <= 0;
                    return (
                      <td key={venue.id}
                        style={{ padding: "6px 10px", border: "1px solid #EAEAEC", textAlign: "center", background: isLow ? "#F2E2D3" : "#fff", cursor: "pointer", verticalAlign: "middle" }}
                        onClick={() => !isEditing && startEdit(item.id, venue.id)}>
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input type="number" min={0}
                              style={{ ...inputStyle, width: 56, padding: "3px 6px", fontSize: 12 }}
                              value={cellInput}
                              onChange={(e) => setCellInput(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => { if (e.key === "Enter") void saveCell(); if (e.key === "Escape") setEditingCell(null); }}
                            />
                            <button onClick={(e) => { e.stopPropagation(); void saveCell(); }} disabled={saving}
                              style={{ padding: "3px 7px", fontSize: 11, borderRadius: 4, background: "#1F1F22", color: "#fff", border: "none", cursor: "pointer" }}>
                              {saving ? "…" : "✓"}
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: isLow ? "#92500E" : "#27272A" }}>
                            {stock ? `${stock.quantity} / ${stock.reserved_quantity}` : "—"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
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
  fontFamily: "inherit",
};

// ─── DEMO PERSONAS ─────────────────────────────────────────────────────────────
// Requester: Ahmed Rahman (EMP-2847) — submits orders
// Admin: Farzana Islam (EMP-0445) — approves/rejects/assigns
// Mover: Karim (EMP-9001) — updates status

const ADMIN_ID = "EMP-0445";

type View = "list" | "new" | "items" | "venues" | "stock";

function MovementOrdersPage() {
  const { currentUser } = useCurrentUser();
  const isAdmin = currentUser.employee_id === ADMIN_ID;
  const [view, setView] = useState<View>("list");
  const [orders, setOrders] = useState<MO[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);

    // An administrator sees every order; anybody else the ones they raised
    // and the ones they are assigned to move.
    const base = () => db.from("movement_orders").select("*").order("created_at", { ascending: false });
    const [mine, moving] = isAdmin
      ? [await base(), { data: [], error: null }]
      : await Promise.all([base().eq("requester_id", currentUser.employee_id), base().eq("assigned_mover_id", currentUser.employee_id)]);
    const error = mine.error ?? moving.error;
    const seen = new Set<string>();
    const data = [...((mine.data ?? []) as { id: string; created_at: string | Date }[]), ...((moving.data ?? []) as { id: string; created_at: string | Date }[])]
      .filter((o) => !seen.has(o.id) && seen.add(o.id))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    if (error) { toast.error("Failed to load orders"); setLoading(false); return; }

    const rows = (data ?? []) as MO[];

    const requesterIds = [...new Set(rows.map((r) => r.requester_id))];
    const moverIds = [...new Set(rows.map((r) => r.assigned_mover_id).filter(Boolean) as string[])];
    const empIds = [...new Set([...requesterIds, ...moverIds])];

    if (empIds.length > 0) {
      const { data: emps } = await db.from("employees").select("employee_id, name").in("employee_id", empIds);
      const empMap: Record<string, string> = {};
      (emps ?? []).forEach((e) => { empMap[e.employee_id] = e.name; });
      rows.forEach((r) => {
        r.requesterName = empMap[r.requester_id];
        r.moverName = r.assigned_mover_id ? empMap[r.assigned_mover_id] ?? null : null;
      });
    }
    setOrders(rows);
    setLoading(false);
  }, [currentUser.employee_id, isAdmin]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => { setView("list"); setExpanded(null); }, [currentUser.employee_id]);

  const visible = filterStatus === "all" ? orders : orders.filter((o) => o.status === filterStatus);

  if (view === "new") {
    return <NewOrderForm onCancel={() => setView("list")} onSaved={() => { setView("list"); void load(); }} />;
  }
  if (view === "items")  return <ItemsView onBack={() => setView("list")} />;
  if (view === "venues") return <VenuesView onBack={() => setView("list")} />;
  if (view === "stock")  return <StockGridView onBack={() => setView("list")} />;

  return (
    <div className="max-w-5xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 500, letterSpacing: "-0.02em", color: "#0F0F12", margin: 0 }}>
            Movement Orders
          </h1>
          <p style={{ marginTop: 5, fontSize: 13.5, color: "#6B6B76" }}>
            {isAdmin ? "Manage and process inter-floor item transfer requests." : "Request and track item movements across floors."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {orders.length > 0 && (
            <button
              onClick={() => {
                const csv = toCsv(orders, [
                  { key: "ref_number", label: "Ref Number" },
                  { key: "item_name", label: "Item" },
                  { key: "quantity", label: "Quantity" },
                  { key: "source_location", label: "Source" },
                  { key: "destination_location", label: "Destination" },
                  { key: "status", label: "Status" },
                  { key: "requesterName", label: "Requester" },
                  { key: "created_at", label: "Created At" },
                ]);
                downloadCsv(`movement-orders-${new Date().toISOString().slice(0, 10)}.csv`, csv);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg"
              style={{ padding: "9px 14px", fontSize: 13, background: "#fff", border: "1px solid #EAEAEC", color: "#27272A", cursor: "pointer" }}
            >
              <Download size={14} /> Export CSV
            </button>
          )}
          {!isAdmin && (
            <button
              onClick={() => setView("new")}
              className="inline-flex items-center gap-1.5 rounded-lg"
              style={{ padding: "9px 16px", fontSize: 13, fontWeight: 500, background: "var(--color-brand-500)", color: "#fff", border: "none", cursor: "pointer" }}
            >
              <Plus size={14} /> New Request
            </button>
          )}
        </div>
      </div>

      {isAdmin && <AdminBar onNavigate={setView} />}

      {/* Status filter tabs */}
      <div className="flex gap-1 flex-wrap mb-5">
        {/* Every status an order can be in, so the tabs add up to All. */}
        {["all", "submitted", "approved", "in_transit", "completed", "on_hold", "rejected",
          ...Array.from(new Set(orders.map((o) => o.status))).filter((x) => !(x in STATUS_LABELS))].map((s) => {
          const active = s === filterStatus;
          const cfg = STATUS_LABELS[s];
          return (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              style={{
                padding: "5px 12px",
                fontSize: 12,
                borderRadius: 9999,
                border: `1px solid ${active ? (cfg?.color ?? "#0F0F12") : "#EAEAEC"}`,
                background: active ? (cfg?.bg ?? "#F2F4F7") : "#fff",
                color: active ? (cfg?.color ?? "#0F0F12") : "#3F3F46",
                cursor: "pointer",
                fontWeight: active ? 600 : 400,
              }}
            >
              {s === "all" ? "All" : STATUS_LABELS[s]?.label ?? s}
              {s === "all" && <span style={{ marginLeft: 5, color: "#9A9AA3" }}>({orders.length})</span>}
              {s !== "all" && <span style={{ marginLeft: 5, color: "inherit", opacity: 0.6 }}>({orders.filter((o) => o.status === s).length})</span>}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center gap-2" style={{ fontSize: 13, color: "#9A9AA3", padding: "48px 0" }}>
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl text-center" style={{ padding: "64px 24px", border: "1px dashed #EAEAEC", color: "#9A9AA3", fontSize: 13 }}>
          {filterStatus === "all"
            ? "No movement orders yet."
            : `No orders with status "${STATUS_LABELS[filterStatus]?.label ?? filterStatus}".`}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              isAdmin={isAdmin}
              expanded={expanded === order.id}
              onToggle={() => setExpanded(expanded === order.id ? null : order.id)}
              onRefresh={load}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function OrderCard({
  order,
  isAdmin,
  expanded,
  onToggle,
  onRefresh,
}: {
  order: MO;
  isAdmin: boolean;
  expanded: boolean;
  onToggle: () => void;
  onRefresh: () => void;
}) {
  const { currentUser } = useCurrentUser();
  const [actioning, setActioning] = useState(false);
  const [comment, setComment] = useState("");
  const [moverIdInput, setMoverIdInput] = useState(order.assigned_mover_id ?? "");
  const [items, setItems] = useState<Item[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [editItemId, setEditItemId] = useState(order.item_id ?? "");
  const [editSourceVenueId, setEditSourceVenueId] = useState(order.source_venue_id ?? "");
  const [editDestVenueId, setEditDestVenueId] = useState(order.destination_venue_id ?? "");
  const [editQuantity, setEditQuantity] = useState(String(order.quantity));

  useEffect(() => {
    if (!expanded || !isAdmin) return;
    Promise.all([
      db.from("items").select("*").order("name"),
      db.from("venues").select("*").order("name"),
    ]).then(([{ data: itemsData }, { data: venuesData }]) => {
      setItems((itemsData ?? []) as Item[]);
      setVenues((venuesData ?? []) as Venue[]);
    });
  }, [expanded, isAdmin]);

  const [stockInfo, setStockInfo] = useState<ItemStock | null>(null);

  useEffect(() => {
    const itemId  = editItemId  || order.item_id;
    const venueId = editSourceVenueId || order.source_venue_id;
    if (!expanded || !isAdmin || !itemId || !venueId) { setStockInfo(null); return; }
    db.from("item_stock").select("*")
      .eq("item_id", itemId)
      .eq("venue_id", venueId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) { toast.error("Could not load stock info"); return; }
        setStockInfo(data as ItemStock | null);
      });
  }, [expanded, isAdmin, editItemId, editSourceVenueId, order.item_id, order.source_venue_id]);

  async function handleApprove() {
    if (!moverIdInput.trim()) { toast.error("Enter a mover employee ID"); return; }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      toast.error("Enter a quantity of at least 1");
      return;
    }
    setActioning(true);

    // Releasing the reservation, moving the stock and setting the status
    // are one thing, not three. They used to be three separate calls and
    // a failure part-way left the stock moved with the order still
    // awaiting approval — see db/004_stock.sql.
    const { error } = await db.rpc("approve_movement_order", {
      p_order_id: order.id,
      p_item_id: editItemId || null,
      p_from_venue: editSourceVenueId || null,
      p_to_venue: editDestVenueId || null,
      p_qty: parsedQuantity,
      p_mover: moverIdInput.trim(),
      p_comment: comment.trim() || null,
    });

    setActioning(false);
    if (error) { toast.error("Approval failed: " + error.message); return; }
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "approved",
      entity_type: "movement_order",
      entity_id: order.id,
      detail: `Approved movement order ${order.ref_number}`,
    });
    toast.success("Order approved and mover assigned");
    onRefresh();
  }

  async function handleReject() {
    setActioning(true);
    if (order.item_id && order.source_venue_id) {
      await db.rpc("release_reservation", {
        p_item_id: order.item_id,
        p_venue_id: order.source_venue_id,
        p_qty: order.quantity,
      });
    }
    const { error } = await db.from("movement_orders").update({
      status: "rejected",
      admin_comment: comment.trim() || null,
    }).eq("id", order.id);
    setActioning(false);
    if (error) { toast.error("Update failed: " + error.message); return; }
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "rejected",
      entity_type: "movement_order",
      entity_id: order.id,
      detail: `Rejected movement order ${order.ref_number}`,
    });
    toast.success("Order rejected");
    onRefresh();
  }

  async function handleOnHold() {
    setActioning(true);
    const { error } = await db.from("movement_orders").update({
      status: "on_hold",
      admin_comment: comment.trim() || null,
    }).eq("id", order.id);
    setActioning(false);
    if (error) { toast.error("Update failed: " + error.message); return; }
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "on_hold",
      entity_type: "movement_order",
      entity_id: order.id,
      detail: `Placed movement order ${order.ref_number} on hold`,
    });
    toast.success("Order placed on hold");
    onRefresh();
  }

  async function markInTransit() {
    setActioning(true);
    await db.from("movement_orders").update({ status: "in_transit" }).eq("id", order.id);
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "status_changed",
      entity_type: "movement_order",
      entity_id: order.id,
      detail: `Marked movement order ${order.ref_number} in transit`,
    });
    setActioning(false);
    toast.success("Status updated: In Transit");
    onRefresh();
  }

  async function markCompleted() {
    setActioning(true);
    await db.from("movement_orders").update({ status: "completed" }).eq("id", order.id);
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "status_changed",
      entity_type: "movement_order",
      entity_id: order.id,
      detail: `Completed movement order ${order.ref_number}`,
    });
    setActioning(false);
    toast.success("Movement order completed");
    onRefresh();
  }


  const effectiveVenueId = editSourceVenueId !== "" ? editSourceVenueId : order.source_venue_id;
  const isSameVenue = effectiveVenueId !== null && effectiveVenueId === order.source_venue_id;
  const othersReserved = stockInfo
    ? isSameVenue ? Math.max(0, stockInfo.reserved_quantity - order.quantity) : stockInfo.reserved_quantity
    : 0;
  // parseInt("") is NaN, and every comparison against NaN is false — so
  // an empty box used to read as "not over stock" and left Approve live.
  const parsedQuantity = Number.parseInt(editQuantity, 10);
  const quantityValid = Number.isFinite(parsedQuantity) && parsedQuantity > 0;
  const isOverStock = stockInfo !== null && quantityValid && parsedQuantity > stockInfo.quantity;

  return (
    <div className="rounded-xl bg-white" style={{ border: "1px solid #EAEAEC" }}>
      <button className="w-full text-left" onClick={onToggle} style={{ padding: "16px 18px", display: "block" }}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="flex items-center gap-2.5 flex-wrap mb-1.5">
              <span style={{ fontWeight: 500, fontSize: 15, color: "#0F0F12" }}>{order.item_name}</span>
              {order.item_type && <span style={{ fontSize: 12, color: "#6B6B76" }}>{order.item_type}</span>}
              <StatusBadge status={order.status} />
            </div>
            <div className="flex items-center gap-1.5" style={{ fontSize: 12.5, color: "#3F3F46" }}>
              <MapPin size={12} style={{ color: "#9A9AA3" }} />
              {order.source_location}
              <ArrowRight size={11} style={{ color: "#9A9AA3" }} />
              {order.destination_location}
              <span style={{ color: "#DCDCE0", marginLeft: 4 }}>·</span>
              <Package size={12} style={{ color: "#9A9AA3" }} />
              Qty {order.quantity}
            </div>
            <div style={{ fontSize: 12, color: "#9A9AA3", marginTop: 4 }}>
              Ref: <span className="font-mono">{order.ref_number}</span>
              {" · "}
              {isAdmin ? (
                <span>Requested by <strong style={{ color: "#3F3F46" }}>{order.requesterName ?? order.requester_id}</strong></span>
              ) : null}
              {" · "}{fmtDate(order.created_at)}
            </div>
          </div>
          <span style={{ color: "#9A9AA3" }}>{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
        </div>
      </button>

      {expanded && (
        <div style={{ borderTop: "1px solid #F2F4F7", background: "#F7F8FA", padding: "16px 18px" }}>
          {/* Details grid */}
          <div className="grid gap-x-6 gap-y-3 mb-4" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
            <DetailItem icon={<Box size={13} />} label="Item Type" value={order.item_type ?? "—"} />
            <DetailItem icon={<Package size={13} />} label="Quantity" value={String(order.quantity)} />
            <DetailItem icon={<MapPin size={13} />} label="From" value={order.source_location} />
            <DetailItem icon={<MapPin size={13} />} label="To" value={order.destination_location} />
            {order.preferred_time && (
              <DetailItem icon={<ClipboardList size={13} />} label="Preferred Time" value={order.preferred_time} />
            )}
            {order.assigned_mover_id && (
              <DetailItem icon={<Truck size={13} />} label="Assigned Mover" value={order.moverName ?? order.assigned_mover_id} />
            )}
          </div>
          {order.justification && (
            <div className="rounded-md mb-4" style={{ padding: "10px 12px", background: "#fff", border: "1px solid #EAEAEC", fontSize: 13, color: "#27272A" }}>
              <span style={{ fontSize: 11, color: "#9A9AA3", display: "block", marginBottom: 3 }}>Justification</span>
              {order.justification}
            </div>
          )}
          {order.admin_comment && (
            <div className="rounded-md mb-4" style={{ padding: "10px 12px", background: "#FFF8F0", border: "1px solid #FCD4AC", fontSize: 13, color: "#7C4712" }}>
              <span style={{ fontSize: 11, color: "#9A5612", display: "block", marginBottom: 3 }}>Admin Comment</span>
              {order.admin_comment}
            </div>
          )}

          {isAdmin && order.status === "submitted" && stockInfo && (
            <div className="flex items-center gap-2 mb-3 rounded-md"
              style={{ padding: "8px 12px", background: "#EDFAF1", border: "1px solid #BFF3D5" }}>
              <Package size={13} style={{ color: "#1E9B52", flexShrink: 0 }} />
              <span style={{ fontSize: 12.5, color: "#187D42" }}>
                {order.item_name} @ {order.source_location}:{" "}
                <strong>{stockInfo!.quantity} in stock</strong>
                {othersReserved > 0 && <> · {othersReserved} other pending requests</>}
              </span>
              {isOverStock && (
                <span style={{ marginLeft: 6, fontSize: 11.5, fontWeight: 500, color: "#92500E", background: "#F2E2D3", padding: "2px 7px", borderRadius: 4 }}>
                  ⚠ Low stock
                </span>
              )}
            </div>
          )}

          {/* Admin actions */}
          {isAdmin && order.status === "submitted" && (
            <div className="flex flex-col gap-3 pt-2" style={{ borderTop: "1px solid #F0F0F0" }}>
              <div className="grid gap-3" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <label className="flex flex-col gap-1">
                  <span style={{ fontSize: 11, color: "#9A9AA3" }}>Item</span>
                  <div style={{ position: "relative" }}>
                    <select style={{ ...inputStyle, fontSize: 12, appearance: "none" }} value={editItemId} onChange={(e) => setEditItemId(e.target.value)}>
                      <option value="">Select item…</option>
                      {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                    <ChevronDown size={12} style={{ position: "absolute", right: 8, top: 10, color: "#9A9AA3", pointerEvents: "none" }} />
                  </div>
                </label>
                <label className="flex flex-col gap-1">
                  <span style={{ fontSize: 11, color: "#9A9AA3" }}>Quantity</span>
                  <input type="number" min={1} style={{ ...inputStyle, fontSize: 12 }} value={editQuantity} onChange={(e) => setEditQuantity(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1">
                  <span style={{ fontSize: 11, color: "#9A9AA3" }}>Source venue</span>
                  <div style={{ position: "relative" }}>
                    <select style={{ ...inputStyle, fontSize: 12, appearance: "none" }} value={editSourceVenueId} onChange={(e) => setEditSourceVenueId(e.target.value)}>
                      <option value="">Select venue…</option>
                      {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                    <ChevronDown size={12} style={{ position: "absolute", right: 8, top: 10, color: "#9A9AA3", pointerEvents: "none" }} />
                  </div>
                </label>
                <label className="flex flex-col gap-1">
                  <span style={{ fontSize: 11, color: "#9A9AA3" }}>Destination venue</span>
                  <div style={{ position: "relative" }}>
                    <select style={{ ...inputStyle, fontSize: 12, appearance: "none" }} value={editDestVenueId} onChange={(e) => setEditDestVenueId(e.target.value)}>
                      <option value="">Select venue…</option>
                      {venues.filter((v) => v.id !== editSourceVenueId).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                    <ChevronDown size={12} style={{ position: "absolute", right: 8, top: 10, color: "#9A9AA3", pointerEvents: "none" }} />
                  </div>
                </label>
              </div>
              <div className="flex gap-2 items-end flex-wrap">
                <div className="flex flex-col gap-1 flex-1" style={{ minWidth: 160 }}>
                  <label style={{ fontSize: 11.5, color: "#6B6B76" }}>Assign mover (Emp ID)</label>
                  <input style={{ ...inputStyle, fontSize: 12 }} placeholder="e.g. EMP-9001" value={moverIdInput} onChange={(e) => setMoverIdInput(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1 flex-1">
                  <label style={{ fontSize: 11.5, color: "#6B6B76" }}>Comment (optional)</label>
                  <input style={{ ...inputStyle, fontSize: 12 }} placeholder="Notes for requester…" value={comment} onChange={(e) => setComment(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={handleApprove} disabled={actioning || isOverStock || !quantityValid}
                  className="inline-flex items-center gap-1.5 rounded-md font-medium text-white"
                  style={{ padding: "7px 14px", fontSize: 13, background: "#1F1F22", border: "none", cursor: (actioning || isOverStock || !quantityValid) ? "not-allowed" : "pointer", opacity: (actioning || isOverStock || !quantityValid) ? 0.6 : 1 }}>
                  <User size={13} /> Approve & Assign Mover
                </button>
                <button onClick={handleReject} disabled={actioning}
                  className="inline-flex items-center gap-1.5 rounded-md font-medium"
                  style={{ padding: "7px 12px", fontSize: 13, color: "#B91C1C", border: "1px solid #FECACA", background: "#fff", cursor: actioning ? "not-allowed" : "pointer" }}>
                  <XCircle size={13} /> Reject
                </button>
                <button onClick={handleOnHold} disabled={actioning}
                  className="inline-flex items-center gap-1.5 rounded-md font-medium"
                  style={{ padding: "7px 12px", fontSize: 13, color: "#3F3F46", border: "1px solid #EAEAEC", background: "#fff", cursor: actioning ? "not-allowed" : "pointer" }}>
                  Clarify
                </button>
              </div>
            </div>
          )}

          {/* Mover / admin in-transit → complete flow */}
          {order.status === "approved" && (isAdmin || order.assigned_mover_id === currentUser.employee_id) && (
            <div className="flex gap-2 pt-2" style={{ borderTop: "1px solid #F0F0F0" }}>
              <button
                onClick={markInTransit}
                disabled={actioning}
                className="inline-flex items-center gap-1.5 rounded-md font-medium"
                style={{ padding: "7px 14px", fontSize: 13, background: "#F2E2D3", color: "#92500E", border: "1px solid #FAC38D", cursor: actioning ? "not-allowed" : "pointer" }}
              >
                <Truck size={13} /> Mark In Transit
              </button>
            </div>
          )}
          {order.status === "in_transit" && (isAdmin || order.assigned_mover_id === currentUser.employee_id) && (
            <div className="flex gap-2 pt-2" style={{ borderTop: "1px solid #F0F0F0" }}>
              <button
                onClick={markCompleted}
                disabled={actioning}
                className="inline-flex items-center gap-1.5 rounded-md font-medium text-white"
                style={{ padding: "7px 14px", fontSize: 13, background: "#1E9B52", border: "none", cursor: actioning ? "not-allowed" : "pointer", opacity: actioning ? 0.6 : 1 }}
              >
                <CheckCircle2 size={13} /> Mark Delivered
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DetailItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-0.5" style={{ fontSize: 11, color: "#9A9AA3" }}>
        {icon} {label}
      </div>
      <div style={{ fontSize: 13, color: "#0F0F12", fontWeight: 500 }}>{value}</div>
    </div>
  );
}

function NewOrderForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const { currentUser } = useCurrentUser();
  const [items, setItems] = useState<Item[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [selectedItemId, setSelectedItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [sourceVenueId, setSourceVenueId] = useState("");
  const [destVenueId, setDestVenueId] = useState("");
  const [justification, setJustification] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [sourceStock, setSourceStock] = useState<ItemStock | null>(null);
  const [stockLoading, setStockLoading] = useState(false);

  useEffect(() => {
    Promise.all([
      db.from("items").select("*").order("name"),
      db.from("venues").select("*").order("name"),
    ]).then(([{ data: itemsData }, { data: venuesData }]) => {
      setItems((itemsData ?? []) as Item[]);
      setVenues((venuesData ?? []) as Venue[]);
    });
  }, []);

  useEffect(() => {
    if (!selectedItemId || !sourceVenueId) { setSourceStock(null); return; }
    setStockLoading(true);
    db.from("item_stock").select("*")
      .eq("item_id", selectedItemId)
      .eq("venue_id", sourceVenueId)
      .maybeSingle()
      .then(({ data }) => { setSourceStock(data as ItemStock | null); setStockLoading(false); });
  }, [selectedItemId, sourceVenueId]);

  async function handleSubmit() {
    if (!selectedItemId) { toast.error("Select an item"); return; }
    if (!sourceVenueId)  { toast.error("Select a source venue"); return; }
    if (!destVenueId)    { toast.error("Select a destination venue"); return; }
    if (sourceVenueId === destVenueId) { toast.error("Source and destination must be different"); return; }
    const qty = parseInt(quantity, 10);
    if (!qty || qty < 1) { toast.error("Quantity must be at least 1"); return; }
    if (sourceStock !== null && sourceStock.quantity === 0) { toast.error("No stock available at this venue"); return; }

    const item        = items.find((i) => i.id === selectedItemId);
    const sourceVenue = venues.find((v) => v.id === sourceVenueId);
    const destVenue   = venues.find((v) => v.id === destVenueId);

    setSaving(true);
    const ref = "MO-" + Date.now().toString(36).toUpperCase();
    const { error } = await db.from("movement_orders").insert({
      ref_number: ref,
      requester_id: currentUser.employee_id,
      item_name: item?.name ?? "",
      item_type: item?.type ?? null,
      item_id: selectedItemId,
      quantity: qty,
      source_location: sourceVenue?.name ?? "",
      source_venue_id: sourceVenueId,
      destination_location: destVenue?.name ?? "",
      destination_venue_id: destVenueId,
      justification: justification.trim() || null,
      preferred_time: preferredTime || null,
      status: "submitted",
    });
    if (error) { toast.error("Failed to submit: " + error.message); setSaving(false); return; }

    const { error: stockErr } = await db.rpc("reserve_stock", {
      p_item_id: selectedItemId,
      p_venue_id: sourceVenueId,
      p_qty: qty,
    });
    if (stockErr) toast.warning("Stock not reserved: " + stockErr.message);

    setSaving(false);
    toast.success(`Movement order ${ref} submitted`);
    onSaved();
  }

  return (
    <div className="max-w-2xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <div className="mb-6">
        <button
          onClick={onCancel}
          style={{ fontSize: 12.5, color: "#6B6B76", background: "none", border: "none", cursor: "pointer", marginBottom: 12 }}
        >
          ← Back to Movement Orders
        </button>
        <h1 style={{ fontSize: 22, fontWeight: 500, color: "#0F0F12", margin: 0 }}>New Movement Order</h1>
        <p style={{ marginTop: 5, fontSize: 13, color: "#6B6B76" }}>
          Request an inter-floor transfer of items within the office building.
        </p>
      </div>

      <div className="flex flex-col gap-5 rounded-xl bg-white" style={{ padding: 24, border: "1px solid #EAEAEC" }}>
        {/* Item details */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Box size={14} style={{ color: "#3F3F46" }} />
            <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A", letterSpacing: "0.04em", textTransform: "uppercase" }}>Item Details</span>
          </div>
          <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <label className="flex flex-col gap-1.5" style={{ gridColumn: "1 / -1" }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Item <span style={{ color: "#DC2626" }}>*</span></span>
              <div style={{ position: "relative" }}>
                <select style={{ ...inputStyle, appearance: "none" }} value={selectedItemId} onChange={(e) => setSelectedItemId(e.target.value)}>
                  <option value="">Select item…</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.type ? ` (${i.type})` : ""}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
              </div>
            </label>
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Quantity <span style={{ color: "#DC2626" }}>*</span></span>
              <input type="number" min={1} style={inputStyle} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </label>
          </div>
        </div>

        {/* Location */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <MapPin size={14} style={{ color: "#3F3F46" }} />
            <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A", letterSpacing: "0.04em", textTransform: "uppercase" }}>Locations</span>
          </div>
          <div className="grid gap-4 items-start" style={{ gridTemplateColumns: "1fr auto 1fr" }}>
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Source (From) <span style={{ color: "#DC2626" }}>*</span></span>
              <div style={{ position: "relative" }}>
                <select style={{ ...inputStyle, appearance: "none" }} value={sourceVenueId} onChange={(e) => setSourceVenueId(e.target.value)}>
                  <option value="">Select venue…</option>
                  {venues.map((v) => <option key={v.id} value={v.id}>{v.name}{v.floor ? ` – ${v.floor}` : ""}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
              </div>
              {sourceVenueId && selectedItemId && (
                <span style={{ fontSize: 11, color: "#6B6B76" }}>
                  {stockLoading ? "Checking stock…" : sourceStock
                    ? `${sourceStock.quantity} in stock${sourceStock.reserved_quantity > 0 ? ` · ${sourceStock.reserved_quantity} pending requests` : ""}`
                    : "No stock record — admin will check."}
                </span>
              )}
            </label>
            <ArrowRight size={16} style={{ color: "#9A9AA3", marginTop: 30 }} />
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Destination (To) <span style={{ color: "#DC2626" }}>*</span></span>
              <div style={{ position: "relative" }}>
                <select style={{ ...inputStyle, appearance: "none" }} value={destVenueId} onChange={(e) => setDestVenueId(e.target.value)}>
                  <option value="">Select venue…</option>
                  {venues.filter((v) => v.id !== sourceVenueId).map((v) => <option key={v.id} value={v.id}>{v.name}{v.floor ? ` – ${v.floor}` : ""}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 11, color: "#9A9AA3", pointerEvents: "none" }} />
              </div>
            </label>
          </div>
          {sourceStock !== null && sourceStock.quantity === 0 && (
            <div className="rounded-md flex items-start gap-2 mt-3" style={{ padding: "9px 12px", background: "#FEF2F2", border: "1px solid #FECACA" }}>
              <span style={{ fontSize: 13 }}>🚫</span>
              <p style={{ fontSize: 12.5, color: "#B91C1C", margin: 0 }}>
                No stock available at this venue. Please select a different source.
              </p>
            </div>
          )}
          {sourceStock !== null && sourceStock.quantity > 0 && parseInt(quantity) > sourceStock.quantity && (
            <div className="rounded-md flex items-start gap-2 mt-3" style={{ padding: "9px 12px", background: "#FFF6E8", border: "1px solid #FAC38D" }}>
              <span style={{ fontSize: 13 }}>⚠️</span>
              <p style={{ fontSize: 12.5, color: "#92500E", margin: 0 }}>
                Only {sourceStock.quantity} in stock at this venue. Admin will review before approving.
              </p>
            </div>
          )}
        </div>

        {/* Additional details */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <ClipboardList size={14} style={{ color: "#3F3F46" }} />
            <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A", letterSpacing: "0.04em", textTransform: "uppercase" }}>Additional Details</span>
          </div>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Justification / Reason</span>
              <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} placeholder="Why is this item being moved? Any context…" value={justification} onChange={(e) => setJustification(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 12, fontWeight: 500, color: "#27272A" }}>Preferred Date & Time</span>
              <input type="datetime-local" style={inputStyle} value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} />
              <span style={{ fontSize: 11, color: "#9A9AA3" }}>The admin will assign the mover accordingly.</span>
            </label>
          </div>
        </div>

        {/* Approval note */}
        <div className="rounded-md flex items-start gap-2.5" style={{ padding: "10px 12px", background: "#EDFAF1", border: "1px solid #BFF3D5" }}>
          <CheckCircle2 size={14} style={{ color: "#1E9B52", marginTop: 1, flexShrink: 0 }} />
          <p style={{ fontSize: 12.5, color: "#187D42", margin: 0 }}>
            This request will be reviewed by your supervisor. You'll be notified once approved and a mover is assigned.
          </p>
        </div>

        <div className="flex gap-2 justify-end">
          <button onClick={onCancel} style={{ padding: "8px 16px", borderRadius: 6, fontSize: 13, background: "#fff", border: "1px solid #EAEAEC", color: "#3F3F46", cursor: "pointer" }}>
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md font-medium text-white"
            style={{ padding: "8px 18px", fontSize: 13, background: "var(--color-brand-500)", border: "none", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}
          >
            {saving ? <><Loader2 size={13} className="animate-spin" /> Submitting…</> : "Submit Request"}
          </button>
        </div>
      </div>
    </div>
  );
}
